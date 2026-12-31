"use server";

import { randomBytes } from "node:crypto";
import { AccountType, BranchOnboardingStatus, CashMovementType, CashSessionStatus, FinanceEndpointType, FinanceEntryStatus, FinanceEntryType, FinanceTransferStatus, FiscalPeriodStatus, JournalEntryStatus, Prisma, RecurringExpenseInterval } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { createAccountingDraft } from "@/lib/accounting-drafts";
import { getFinanceApprovalDecision } from "@/lib/finance-approval";
import { calculateCashMovementBalance, calculateCashSessionBalance } from "@/lib/finance-metrics";
import { getPrisma } from "@/lib/prisma";
import { generateDueRecurringExpenseDrafts } from "@/lib/recurring-expense-service";

const branchScope = (user: Awaited<ReturnType<typeof requirePermission>>, branchId: string) => ({
  id: branchId,
  organizationId: user.organizationId,
  status: "ACTIVE" as const,
  onboardingStatus: BranchOnboardingStatus.ACTIVE,
  ...(user.scopeAllBranches ? {} : { userAccess: { some: { userId: user.id } } }),
});

export async function createFinanceEntryAction(input: {
  branchId: string; type: string; category: string; description: string; amount: string;
  method: string; reference: string; incurredAt: string;
}) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({
    branchId: z.uuid(),
    type: z.nativeEnum(FinanceEntryType),
    category: z.string().trim().min(2).max(80),
    description: z.string().trim().min(3).max(300),
    amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL", "OTHER"]),
    reference: z.string().trim().max(100),
    incurredAt: z.iso.date(),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the financial entry." };
  const amount = new Prisma.Decimal(parsed.data.amount);
  if (!amount.greaterThan(0)) return { error: "Amount must be greater than zero." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: branchScope(user, parsed.data.branchId), select: { id: true } });
  if (!branch) return { error: "Select a branch within your access." };
  const entry = await prisma.$transaction(async (tx) => {
    const rules = await tx.workflowRule.findMany({
      where: {
        organizationId: user.organizationId,
        entityType: "FINANCE_ENTRY",
        isActive: true,
        OR: [{ branchId: branch.id }, { branchId: null }],
      },
      orderBy: { thresholdAmount: "desc" },
    });
    const approvalDecision = getFinanceApprovalDecision(rules, branch.id, amount);
    const approvalRule = approvalDecision.rule;
    const requiresApproval = approvalDecision.requiresApproval;
    const created = await tx.financeEntry.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        recordedById: user.id,
        type: parsed.data.type,
        category: parsed.data.category,
        description: parsed.data.description,
        amount,
        method: parsed.data.method,
        reference: parsed.data.reference || null,
        status: requiresApproval ? FinanceEntryStatus.PENDING_APPROVAL : FinanceEntryStatus.APPROVED,
        ...(!requiresApproval ? { approvedById: user.id, approvedAt: new Date() } : {}),
        incurredAt: new Date(`${parsed.data.incurredAt}T00:00:00.000Z`),
      },
    });
    if (requiresApproval) {
      await tx.workflowRequest.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          ruleId: approvalRule?.id ?? null,
          entityType: "FINANCE_ENTRY",
          entityId: created.id,
          title: `${parsed.data.type === FinanceEntryType.EXPENSE ? "Expense" : "Income"}: ${parsed.data.category}`,
          amount,
          approverPermission: approvalRule?.approverPermission ?? "approve_finance_entries",
          requestedById: user.id,
        },
      });
    }
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: requiresApproval ? "finance.entry_submitted" : `finance.${parsed.data.type.toLowerCase()}_approved`,
        entity: "FinanceEntry",
        entityId: created.id,
        branchId: branch.id,
        metadata: { amount: amount.toFixed(2), category: parsed.data.category, method: parsed.data.method, status: created.status },
      },
    });
    return { ...created, requiresApproval };
  });
  revalidatePath("/finance");
  if (entry.requiresApproval) revalidatePath("/workflow-center");
  revalidatePath("/reports");
  return {
    success: entry.requiresApproval
      ? `${parsed.data.type === "INCOME" ? "Income" : "Expense"} submitted for approval.`
      : `${parsed.data.type === "INCOME" ? "Income" : "Expense"} approved and recorded.`,
    entryId: entry.id,
  };
}

export async function payFinanceEntryAction(input: {
  entryId: string; channel: string; cashSessionId: string; bankAccountId: string; method: string; paidAt: string;
}) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({
    entryId: z.uuid(),
    channel: z.enum(["CASH", "BANK"]),
    cashSessionId: z.union([z.uuid(), z.literal("")]),
    bankAccountId: z.union([z.uuid(), z.literal("")]),
    method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
    paidAt: z.iso.date(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the payment details." };
  if ((parsed.data.channel === "CASH") !== (parsed.data.method === "CASH")) return { error: "Choose a payment method that matches the selected cash or bank account." };
  const prisma = getPrisma();
  const paidAt = new Date(`${parsed.data.paidAt}T00:00:00.000Z`);
  let accountingJournalId: string | null = null;
  let accountingWarning = "";
  try {
    await prisma.$transaction(async (tx) => {
      const entry = await tx.financeEntry.findFirst({
        where: {
          id: parsed.data.entryId,
          organizationId: user.organizationId,
          status: FinanceEntryStatus.APPROVED,
          branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
        },
      });
      if (!entry) throw new Error("Approved finance entry not found in your branch scope.");
      const changed = await tx.financeEntry.updateMany({
        where: { id: entry.id, organizationId: user.organizationId, status: FinanceEntryStatus.APPROVED },
        data: { status: FinanceEntryStatus.PAID, paidById: user.id, paidAt, method: parsed.data.method },
      });
      if (changed.count !== 1) throw new Error("Finance entry was settled concurrently. Refresh and retry.");

      const signedAmount = entry.type === FinanceEntryType.INCOME ? entry.amount : entry.amount.negated();
      if (parsed.data.channel === "CASH") {
        if (!parsed.data.cashSessionId) throw new Error("Select an open cash register.");
        const session = await tx.cashSession.findFirst({
          where: {
            id: parsed.data.cashSessionId,
            organizationId: user.organizationId,
            branchId: entry.branchId,
            status: CashSessionStatus.OPEN,
          },
          select: { id: true },
        });
        if (!session) throw new Error("Select an open cash register for this branch.");
        await tx.cashMovement.create({
          data: {
            sessionId: session.id,
            actorId: user.id,
            financeEntryId: entry.id,
            type: entry.type === FinanceEntryType.INCOME ? CashMovementType.INCOME : CashMovementType.EXPENSE,
            amount: entry.amount,
            description: `${entry.type === FinanceEntryType.INCOME ? "Receipt" : "Payment"} · ${entry.category}`,
            reference: entry.reference,
            createdAt: paidAt,
          },
        });
      } else {
        if (!parsed.data.bankAccountId) throw new Error("Select a bank account.");
        const organization = await tx.organization.findUnique({
          where: { id: user.organizationId },
          select: { baseCurrencyCode: true },
        });
        if (!organization) throw new Error("Finance organization was not found.");
        const bankAccount = await tx.bankAccount.findFirst({
          where: {
            id: parsed.data.bankAccountId,
            organizationId: user.organizationId,
            isActive: true,
            currencyCode: organization.baseCurrencyCode,
            OR: [{ branchId: null }, { branchId: entry.branchId }],
          },
          select: { id: true },
        });
        if (!bankAccount) throw new Error("Select an active base-currency bank account available to this branch.");
        await tx.bankTransaction.create({
          data: {
            organizationId: user.organizationId,
            branchId: entry.branchId,
            bankAccountId: bankAccount.id,
            actorId: user.id,
            financeEntryId: entry.id,
            type: entry.type === FinanceEntryType.INCOME ? "FINANCE_RECEIPT" : "FINANCE_PAYMENT",
            amount: signedAmount,
            reference: entry.reference,
            description: `${entry.type === FinanceEntryType.INCOME ? "Receipt" : "Payment"} · ${entry.category}`,
            occurredAt: paidAt,
          },
        });
      }
      const specificRule = await tx.financeAccountingRule.findFirst({
        where: {
          organizationId: user.organizationId,
          branchId: entry.branchId,
          entryType: entry.type,
          category: entry.category,
          isActive: true,
        },
        select: { debitAccountId: true, creditAccountId: true },
      });
      const globalRule = specificRule ? null : await tx.financeAccountingRule.findFirst({
        where: {
          organizationId: user.organizationId,
          branchId: null,
          entryType: entry.type,
          category: entry.category,
          isActive: true,
        },
        select: { debitAccountId: true, creditAccountId: true },
      });
      const mapping = specificRule ?? globalRule;
      const cashAccount = await tx.account.findFirst({
        where: { organizationId: user.organizationId, code: parsed.data.channel === "CASH" ? "1000" : "1010", isActive: true },
        select: { id: true },
      });
      const configuredAccounts = mapping
        ? await tx.account.findMany({
          where: { id: { in: [mapping.debitAccountId, mapping.creditAccountId] }, organizationId: user.organizationId, isActive: true },
          select: { id: true },
        })
        : [];
      const defaultBusinessAccount = await tx.account.findFirst({
        where: { organizationId: user.organizationId, code: entry.type === FinanceEntryType.EXPENSE ? "6000" : "4100", isActive: true },
        select: { id: true },
      });
      const debitAccountId = mapping
        ? (configuredAccounts.some((account) => account.id === mapping.debitAccountId) ? mapping.debitAccountId : null)
        : entry.type === FinanceEntryType.EXPENSE ? defaultBusinessAccount?.id ?? null : cashAccount?.id ?? null;
      const creditAccountId = mapping
        ? (configuredAccounts.some((account) => account.id === mapping.creditAccountId) ? mapping.creditAccountId : null)
        : entry.type === FinanceEntryType.EXPENSE ? cashAccount?.id ?? null : defaultBusinessAccount?.id ?? null;
      const period = await tx.fiscalPeriod.findFirst({
        where: { organizationId: user.organizationId, startsAt: { lte: paidAt }, endsAt: { gte: paidAt }, status: FiscalPeriodStatus.OPEN },
        select: { id: true },
      });
      if (!debitAccountId || !creditAccountId) {
        accountingWarning = mapping
          ? " Accounting draft was not created: the mapped account is inactive or unavailable."
          : " Accounting draft was not created: initialize the chart of accounts or configure a mapping.";
      } else if (!period) {
        accountingWarning = " Accounting draft was not created: no open fiscal period covers the payment date.";
      } else {
        const journal = await createAccountingDraft(tx, {
            organizationId: user.organizationId,
            branchId: entry.branchId,
            periodId: period.id,
            createdById: user.id,
            number: `FIN-${entry.id}`,
            entryDate: paidAt,
            description: `${entry.type === FinanceEntryType.INCOME ? "Finance receipt" : "Finance expense"} · ${entry.category} · ${entry.description}`,
            sourceType: "FINANCE_ENTRY",
            sourceId: entry.id,
            lines: [
              { accountId: debitAccountId, debit: entry.amount, credit: new Prisma.Decimal(0), description: entry.description },
              { accountId: creditAccountId, debit: new Prisma.Decimal(0), credit: entry.amount, description: entry.description },
            ],
        });
        accountingJournalId = journal.id;
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: entry.type === FinanceEntryType.INCOME ? "finance.income_received" : "finance.expense_paid",
          entity: "FinanceEntry",
          entityId: entry.id,
          branchId: entry.branchId,
          metadata: { amount: entry.amount.toFixed(2), method: parsed.data.method, channel: parsed.data.channel, paidAt: paidAt.toISOString(), accountingJournalId, accountingWarning: accountingWarning || null },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Approved finance entry") || error.message.startsWith("Finance entry was settled") || error.message.startsWith("Select ") || error.message.startsWith("Select an active"))) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Financial records changed concurrently. Refresh and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "This finance entry has already been settled." };
    throw error;
  }
  revalidatePath("/finance");
  revalidatePath("/accounting");
  revalidatePath("/reports");
  return { success: `Financial payment recorded.${accountingWarning}` };
}

export async function cancelFinanceEntryAction(input: { entryId: string; reason: string }) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({ entryId: z.uuid(), reason: z.string().trim().min(5).max(500) }).safeParse(input);
  if (!parsed.success) return { error: "Enter a cancellation reason." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const entry = await tx.financeEntry.findFirst({
        where: {
          id: parsed.data.entryId,
          organizationId: user.organizationId,
          status: { in: [FinanceEntryStatus.PENDING_APPROVAL, FinanceEntryStatus.APPROVED] },
          branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
        },
        select: { id: true, branchId: true },
      });
      if (!entry) throw new Error("Only an unpaid pending or approved entry in your branch scope can be cancelled.");
      const updated = await tx.financeEntry.updateMany({
        where: { id: entry.id, organizationId: user.organizationId, status: { in: [FinanceEntryStatus.PENDING_APPROVAL, FinanceEntryStatus.APPROVED] } },
        data: { status: FinanceEntryStatus.CANCELLED, cancelledById: user.id, cancelledAt: new Date(), cancellationReason: parsed.data.reason },
      });
      if (updated.count !== 1) throw new Error("Finance entry changed while being cancelled. Refresh and retry.");
      await tx.workflowRequest.updateMany({
        where: { organizationId: user.organizationId, entityType: "FINANCE_ENTRY", entityId: entry.id, status: "PENDING" },
        data: { status: "CANCELLED", decidedById: user.id, decidedAt: new Date(), decisionNote: parsed.data.reason },
      });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "finance.entry_cancelled",
          entity: "FinanceEntry",
          entityId: entry.id,
          branchId: entry.branchId,
          metadata: { reason: parsed.data.reason },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Only an unpaid") || error.message.startsWith("Finance entry changed"))) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Finance entry changed while being cancelled. Refresh and retry." };
    throw error;
  }
  revalidatePath("/finance");
  revalidatePath("/workflow-center");
  return { success: "Finance entry cancelled with an audit record." };
}

export async function createFinanceTransferAction(input: {
  sourceBranchId: string; destinationBranchId: string; sourceType: string; sourceId: string;
  destinationType: string; destinationId: string; amount: string; currencyCode: string;
  reference: string; description: string; occurredAt: string;
}) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({
    sourceBranchId: z.uuid(),
    destinationBranchId: z.uuid(),
    sourceType: z.nativeEnum(FinanceEndpointType),
    sourceId: z.uuid(),
    destinationType: z.nativeEnum(FinanceEndpointType),
    destinationId: z.uuid(),
    amount: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),
    currencyCode: z.string().trim().regex(/^[A-Z]{3}$/),
    reference: z.string().trim().max(100),
    description: z.string().trim().min(3).max(300),
    occurredAt: z.iso.date(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the transfer details." };
  const amount = new Prisma.Decimal(parsed.data.amount);
  if (amount.lessThanOrEqualTo(0)) return { error: "Transfer amount must be greater than zero." };
  if (parsed.data.sourceType === parsed.data.destinationType && parsed.data.sourceId === parsed.data.destinationId) {
    return { error: "A financial transfer must have different source and destination accounts." };
  }
  const prisma = getPrisma();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const branches = await tx.branch.findMany({
        where: {
          organizationId: user.organizationId,
          id: { in: [parsed.data.sourceBranchId, parsed.data.destinationBranchId] },
          status: "ACTIVE",
          onboardingStatus: BranchOnboardingStatus.ACTIVE,
          ...(user.scopeAllBranches ? {} : { userAccess: { some: { userId: user.id } } }),
        },
        select: { id: true },
      });
      if (new Set(branches.map((branch) => branch.id)).size !== 2) throw new Error("Both transfer branches must be active and within your access.");
      const organization = await tx.organization.findUnique({
        where: { id: user.organizationId },
        select: { baseCurrencyCode: true },
      });
      if (!organization) throw new Error("Finance organization was not found.");

      const validateEndpoint = async (type: FinanceEndpointType, id: string, branchId: string) => {
        if (type === FinanceEndpointType.CASH_REGISTER) {
          if (parsed.data.currencyCode !== organization.baseCurrencyCode) throw new Error("Cash registers use the organization base currency.");
          const session = await tx.cashSession.findFirst({
            where: { id, organizationId: user.organizationId, branchId, status: CashSessionStatus.OPEN },
            select: { id: true },
          });
          if (!session) throw new Error("Select an open cash register in the transfer branch.");
          return { cashSessionId: session.id, bankAccountId: null };
        }
        const account = await tx.bankAccount.findFirst({
          where: {
            id,
            organizationId: user.organizationId,
            isActive: true,
            currencyCode: parsed.data.currencyCode,
            OR: [{ branchId: null }, { branchId }],
          },
          select: { id: true },
        });
        if (!account) throw new Error("Select an active bank account in the transfer currency and branch scope.");
        return { cashSessionId: null, bankAccountId: account.id };
      };

      const source = await validateEndpoint(parsed.data.sourceType, parsed.data.sourceId, parsed.data.sourceBranchId);
      const destination = await validateEndpoint(parsed.data.destinationType, parsed.data.destinationId, parsed.data.destinationBranchId);
      const rules = await tx.workflowRule.findMany({
        where: {
          organizationId: user.organizationId,
          entityType: "FINANCIAL_TRANSFER",
          isActive: true,
          OR: [{ branchId: parsed.data.sourceBranchId }, { branchId: null }],
        },
        orderBy: { thresholdAmount: "desc" },
      });
      const decision = getFinanceApprovalDecision(rules, parsed.data.sourceBranchId, amount);
      const requiresApproval = decision.requiresApproval;
      const request = await tx.financeTransfer.create({
        data: {
          organizationId: user.organizationId,
          sourceBranchId: parsed.data.sourceBranchId,
          destinationBranchId: parsed.data.destinationBranchId,
          sourceType: parsed.data.sourceType,
          destinationType: parsed.data.destinationType,
          sourceCashSessionId: source.cashSessionId,
          sourceBankAccountId: source.bankAccountId,
          destinationCashSessionId: destination.cashSessionId,
          destinationBankAccountId: destination.bankAccountId,
          amount,
          currencyCode: parsed.data.currencyCode,
          reference: parsed.data.reference || null,
          description: parsed.data.description,
          status: requiresApproval ? FinanceTransferStatus.PENDING_APPROVAL : FinanceTransferStatus.APPROVED,
          requestedById: user.id,
          ...(!requiresApproval ? { approvedById: user.id, approvedAt: new Date() } : {}),
          occurredAt: new Date(`${parsed.data.occurredAt}T00:00:00.000Z`),
        },
      });
      if (requiresApproval) {
        await tx.workflowRequest.create({
          data: {
            organizationId: user.organizationId,
            branchId: parsed.data.sourceBranchId,
            ruleId: decision.rule?.id ?? null,
            entityType: "FINANCIAL_TRANSFER",
            entityId: request.id,
            title: `Internal transfer · ${parsed.data.description}`,
            amount,
            approverPermission: decision.rule?.approverPermission ?? "approve_finance_entries",
            requestedById: user.id,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: requiresApproval ? "finance.transfer_submitted" : "finance.transfer_auto_approved",
          entity: "FinanceTransfer",
          entityId: request.id,
          branchId: parsed.data.sourceBranchId,
          metadata: {
            sourceType: parsed.data.sourceType,
            destinationType: parsed.data.destinationType,
            sourceBranchId: parsed.data.sourceBranchId,
            destinationBranchId: parsed.data.destinationBranchId,
            amount: amount.toFixed(2),
            currencyCode: parsed.data.currencyCode,
          },
        },
      });
      return request;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/finance");
    revalidatePath("/workflow-center");
    return {
      success: result.status === FinanceTransferStatus.PENDING_APPROVAL
        ? "Financial transfer submitted for approval."
        : "Financial transfer approved by the configured threshold. Complete it to record the movements.",
      transferId: result.id,
    };
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Both transfer") || error.message.startsWith("Finance organization") || error.message.startsWith("Cash registers") || error.message.startsWith("Select "))) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Transfer records changed concurrently. Refresh and retry." };
    throw error;
  }
}

export async function completeFinanceTransferAction(input: { transferId: string }) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({ transferId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid financial transfer." };
  const prisma = getPrisma();
  let accountingWarning = "";
  try {
    await prisma.$transaction(async (tx) => {
      const transfer = await tx.financeTransfer.findFirst({
        where: {
          id: parsed.data.transferId,
          organizationId: user.organizationId,
          status: FinanceTransferStatus.APPROVED,
          ...(user.scopeAllBranches ? {} : {
            sourceBranchId: { in: user.branchIds },
            destinationBranchId: { in: user.branchIds },
          }),
        },
      });
      if (!transfer) throw new Error("Approved financial transfer not found in your branch scope.");
      const updated = await tx.financeTransfer.updateMany({
        where: { id: transfer.id, organizationId: user.organizationId, status: FinanceTransferStatus.APPROVED },
        data: { status: FinanceTransferStatus.COMPLETED, completedById: user.id, completedAt: new Date() },
      });
      if (updated.count !== 1) throw new Error("Transfer changed while being completed. Refresh and retry.");

      if (transfer.sourceType === FinanceEndpointType.CASH_REGISTER) {
        const sourceSessionId = transfer.sourceCashSessionId;
        if (!sourceSessionId) throw new Error("The source cash register is no longer open.");
        const sourceSession = await tx.cashSession.findFirst({
          where: {
            id: sourceSessionId,
            organizationId: user.organizationId,
            branchId: transfer.sourceBranchId,
            status: CashSessionStatus.OPEN,
          },
          include: { movements: { select: { type: true, amount: true } } },
        });
        if (!sourceSession) {
          throw new Error("The source cash register is no longer open.");
        }
        if (calculateCashSessionBalance(sourceSession.movements).lessThan(transfer.amount)) {
          throw new Error("Transfer amount exceeds the source cash register's available balance.");
        }
        await tx.cashMovement.create({
          data: { sessionId: sourceSessionId, actorId: user.id, financeTransferId: transfer.id, type: CashMovementType.WITHDRAWAL, amount: transfer.amount, reference: transfer.reference, description: `Transfer out · ${transfer.description}`, createdAt: transfer.occurredAt },
        });
      } else {
        if (!transfer.sourceBankAccountId) throw new Error("Source bank account is missing.");
        const sourceAccount = await tx.bankAccount.findFirst({
          where: {
            id: transfer.sourceBankAccountId,
            organizationId: user.organizationId,
            isActive: true,
            currencyCode: transfer.currencyCode,
            OR: [{ branchId: null }, { branchId: transfer.sourceBranchId }],
          },
          select: { openingBalance: true },
        });
        if (!sourceAccount) throw new Error("Source bank account is no longer available.");
        const sourceTransactions = await tx.bankTransaction.aggregate({
          where: { organizationId: user.organizationId, bankAccountId: transfer.sourceBankAccountId },
          _sum: { amount: true },
        });
        const sourceBalance = sourceAccount.openingBalance.plus(sourceTransactions._sum.amount ?? new Prisma.Decimal(0));
        if (sourceBalance.lessThan(transfer.amount)) throw new Error("Transfer amount exceeds the source bank account's recorded balance.");
        await tx.bankTransaction.create({
          data: { organizationId: user.organizationId, branchId: transfer.sourceBranchId, bankAccountId: transfer.sourceBankAccountId, actorId: user.id, financeTransferId: transfer.id, type: "INTERNAL_TRANSFER_OUT", amount: transfer.amount.negated(), reference: transfer.reference, description: `Transfer out · ${transfer.description}`, occurredAt: transfer.occurredAt },
        });
      }

      if (transfer.destinationType === FinanceEndpointType.CASH_REGISTER) {
        const destinationSessionId = transfer.destinationCashSessionId;
        if (!destinationSessionId) throw new Error("The destination cash register is no longer open.");
        const destinationSession = await tx.cashSession.findFirst({
          where: {
            id: destinationSessionId,
            organizationId: user.organizationId,
            branchId: transfer.destinationBranchId,
            status: CashSessionStatus.OPEN,
          },
          select: { id: true },
        });
        if (!destinationSession) {
          throw new Error("The destination cash register is no longer open.");
        }
        await tx.cashMovement.create({
          data: { sessionId: destinationSessionId, actorId: user.id, financeTransferId: transfer.id, type: CashMovementType.DEPOSIT, amount: transfer.amount, reference: transfer.reference, description: `Transfer in · ${transfer.description}`, createdAt: transfer.occurredAt },
        });
      } else {
        if (!transfer.destinationBankAccountId) throw new Error("Destination bank account is missing.");
        const destinationAccount = await tx.bankAccount.findFirst({
          where: {
            id: transfer.destinationBankAccountId,
            organizationId: user.organizationId,
            isActive: true,
            currencyCode: transfer.currencyCode,
            OR: [{ branchId: null }, { branchId: transfer.destinationBranchId }],
          },
          select: { id: true },
        });
        if (!destinationAccount) throw new Error("Destination bank account is no longer available.");
        await tx.bankTransaction.create({
          data: { organizationId: user.organizationId, branchId: transfer.destinationBranchId, bankAccountId: transfer.destinationBankAccountId, actorId: user.id, financeTransferId: transfer.id, type: "INTERNAL_TRANSFER_IN", amount: transfer.amount, reference: transfer.reference, description: `Transfer in · ${transfer.description}`, occurredAt: transfer.occurredAt },
        });
      }
      if (transfer.sourceType !== transfer.destinationType) {
        const [period, accounts] = await Promise.all([
          tx.fiscalPeriod.findFirst({
            where: {
              organizationId: user.organizationId,
              startsAt: { lte: transfer.occurredAt },
              endsAt: { gte: transfer.occurredAt },
              status: FiscalPeriodStatus.OPEN,
            },
            select: { id: true },
          }),
          tx.account.findMany({
            where: { organizationId: user.organizationId, code: { in: ["1000", "1010"] }, isActive: true },
            select: { id: true, code: true },
          }),
        ]);
        const accountsByCode = new Map(accounts.map((account) => [account.code, account.id]));
        const cashAccountId = accountsByCode.get("1000");
        const bankAccountId = accountsByCode.get("1010");
        if (!period || !cashAccountId || !bankAccountId) {
          accountingWarning = !period
            ? " Accounting draft was not created: no open fiscal period covers the transfer date."
            : " Accounting draft was not created: initialize the chart of accounts.";
        } else {
          const cashToBank = transfer.sourceType === FinanceEndpointType.CASH_REGISTER;
          await createAccountingDraft(tx, {
            organizationId: user.organizationId,
            branchId: transfer.sourceBranchId === transfer.destinationBranchId ? transfer.sourceBranchId : null,
            periodId: period.id,
            createdById: user.id,
            number: `FIN-TRF-${transfer.id}`,
            entryDate: transfer.occurredAt,
            description: `Internal cash/bank transfer · ${transfer.description}`,
            sourceType: "FINANCIAL_TRANSFER",
            sourceId: transfer.id,
            lines: [
              { accountId: cashToBank ? bankAccountId : cashAccountId, debit: transfer.amount, credit: new Prisma.Decimal(0), description: "Internal transfer between cash and bank" },
              { accountId: cashToBank ? cashAccountId : bankAccountId, debit: new Prisma.Decimal(0), credit: transfer.amount, description: "Internal transfer between cash and bank" },
            ],
          });
        }
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "finance.transfer_completed",
          entity: "FinanceTransfer",
          entityId: transfer.id,
          branchId: transfer.sourceBranchId,
          metadata: { amount: transfer.amount.toFixed(2), currencyCode: transfer.currencyCode, destinationBranchId: transfer.destinationBranchId, accountingWarning: accountingWarning || null },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Approved financial transfer") || error.message.startsWith("Transfer changed") || error.message.startsWith("The source cash") || error.message.startsWith("The destination cash") || error.message.startsWith("Transfer amount exceeds") || error.message.startsWith("Source bank") || error.message.startsWith("Destination bank"))) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Transfer changed concurrently. Refresh and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "Transfer movements already exist. Refresh the transfer status." };
    throw error;
  }
  revalidatePath("/finance");
  revalidatePath("/accounting");
  revalidatePath("/workflow-center");
  return { success: `Internal transfer completed. It is not recorded as income or expense.${accountingWarning}` };
}

export async function createRecurringExpenseAction(input: {
  branchId: string; title: string; category: string; description: string; amount: string;
  method: string; interval: string; nextDueAt: string;
}) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({
    branchId: z.uuid(),
    title: z.string().trim().min(2).max(120),
    category: z.string().trim().min(2).max(80),
    description: z.string().trim().min(3).max(300),
    amount: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),
    method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL", "OTHER"]),
    interval: z.nativeEnum(RecurringExpenseInterval),
    nextDueAt: z.iso.date(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the recurring expense schedule." };
  const amount = new Prisma.Decimal(parsed.data.amount);
  if (amount.lessThanOrEqualTo(0)) return { error: "Recurring expense amount must be greater than zero." };
  const branch = await getPrisma().branch.findFirst({
    where: branchScope(user, parsed.data.branchId),
    select: { id: true },
  });
  if (!branch) return { error: "Select a branch within your access." };
  const prisma = getPrisma();
  await prisma.$transaction(async (tx) => {
    const created = await tx.recurringExpense.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        createdById: user.id,
        title: parsed.data.title,
        category: parsed.data.category,
        description: parsed.data.description,
        amount,
        method: parsed.data.method,
        interval: parsed.data.interval,
        nextDueAt: new Date(`${parsed.data.nextDueAt}T00:00:00.000Z`),
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "finance.recurring_expense_created",
        entity: "RecurringExpense",
        entityId: created.id,
        branchId: created.branchId,
        metadata: { title: created.title, amount: amount.toFixed(2), interval: created.interval, nextDueAt: created.nextDueAt.toISOString() },
      },
    });
    return created;
  });
  revalidatePath("/finance");
  return { success: "Recurring expense schedule created. Payments are never automatic." };
}

export async function setRecurringExpenseActiveAction(input: { scheduleId: string; isActive: boolean }) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({ scheduleId: z.uuid(), isActive: z.boolean() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid recurring expense schedule." };
  const prisma = getPrisma();
  const found = await prisma.$transaction(async (tx) => {
    const schedule = await tx.recurringExpense.findFirst({
      where: {
        id: parsed.data.scheduleId,
        organizationId: user.organizationId,
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
      select: { id: true, branchId: true },
    });
    if (!schedule) return false;
    await tx.recurringExpense.update({ where: { id: schedule.id }, data: { isActive: parsed.data.isActive } });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: parsed.data.isActive ? "finance.recurring_expense_activated" : "finance.recurring_expense_paused",
        entity: "RecurringExpense",
        entityId: schedule.id,
        branchId: schedule.branchId,
      },
    });
    return true;
  });
  if (!found) return { error: "Recurring expense schedule was not found in your branch scope." };
  revalidatePath("/finance");
  return { success: parsed.data.isActive ? "Recurring expense schedule activated." : "Recurring expense schedule paused." };
}

export async function generateRecurringExpenseDraftsAction() {
  const user = await requirePermission("manage_payments");
  const result = await generateDueRecurringExpenseDrafts({
    organizationId: user.organizationId,
    actorId: user.id,
    ...(!user.scopeAllBranches ? { branchIds: user.branchIds } : {}),
  });
  revalidatePath("/finance");
  revalidatePath("/workflow-center");
  return {
    success: `${result.generated} recurring expense draft${result.generated === 1 ? "" : "s"} generated. No payment was made.${result.skippedConcurrent ? ` ${result.skippedConcurrent} changed concurrently and can be retried.` : ""}`,
  };
}

export async function openCashSessionAction(input: { branchId: string; registerName: string; openingBalance: string; notes: string }) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({
    branchId: z.uuid(),
    registerName: z.string().trim().min(2).max(80),
    openingBalance: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    notes: z.string().trim().max(300),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter a valid opening balance and branch." };
  const openingBalance = new Prisma.Decimal(parsed.data.openingBalance);
  if (openingBalance.lessThan(0)) return { error: "Opening balance cannot be negative." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: branchScope(user, parsed.data.branchId), select: { id: true } });
  if (!branch) return { error: "Select a branch within your access." };
  try {
    const session = await prisma.$transaction(async (tx) => {
      const open = await tx.cashSession.findFirst({
        where: { branchId: branch.id, registerName: parsed.data.registerName, status: { in: [CashSessionStatus.OPEN, CashSessionStatus.PENDING_APPROVAL] } },
        select: { id: true },
      });
      if (open) throw new Error("This cash register is already active or awaiting close approval at the selected branch.");
      const created = await tx.cashSession.create({
        data: {
          organizationId: user.organizationId, branchId: branch.id, openedById: user.id,
          registerName: parsed.data.registerName, openingBalance, notes: parsed.data.notes || null,
          movements: { create: { actorId: user.id, type: CashMovementType.OPENING, amount: openingBalance, description: parsed.data.notes || "Opening float" } },
        },
      });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "cash_session.opened", entity: "CashSession", entityId: created.id, branchId: branch.id, metadata: { registerName: created.registerName, openingBalance: openingBalance.toFixed(2) } } });
      return created;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/finance");
    return { success: "Cash drawer opened.", sessionId: session.id };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The cash drawer changed concurrently. Refresh and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "This cash register is already active or awaiting close approval at the selected branch." };
    if (error instanceof Error && error.message.startsWith("This cash register")) return { error: error.message };
    throw error;
  }
}

export async function recordCashMovementAction(input: { sessionId: string; type: string; amount: string; description: string; reference: string }) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({
    sessionId: z.uuid(),
    type: z.enum(["INCOME", "EXPENSE", "DEPOSIT", "WITHDRAWAL", "ADJUSTMENT"]),
    amount: z.string().regex(/^-?\d+(?:\.\d{1,2})?$/),
    description: z.string().trim().min(3).max(250),
    reference: z.string().trim().max(100),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the cash movement." };
  const amount = new Prisma.Decimal(parsed.data.amount);
  if (amount.isZero() || (parsed.data.type !== "ADJUSTMENT" && amount.lessThan(0))) return { error: "Enter a positive amount. Only adjustments may be negative." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const session = await tx.cashSession.findFirst({
        where: { id: parsed.data.sessionId, organizationId: user.organizationId, status: CashSessionStatus.OPEN, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        include: { movements: { select: { type: true, amount: true } } },
      });
      if (!session) throw new Error("Open cash drawer not found in your branch scope.");
      const currentBalance = calculateCashSessionBalance(session.movements);
      const resultingBalance = calculateCashMovementBalance(currentBalance, parsed.data.type, amount);
      if (resultingBalance.lessThan(0)) throw new Error("Cash movement exceeds the drawer's available balance.");
      await tx.cashMovement.create({ data: { sessionId: session.id, actorId: user.id, type: parsed.data.type as CashMovementType, amount, description: parsed.data.description, reference: parsed.data.reference || null } });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "cash_movement.recorded", entity: "CashSession", entityId: session.id, branchId: session.branchId, metadata: { type: parsed.data.type, amount: amount.toFixed(2), reference: parsed.data.reference } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Open cash drawer") || error.message.startsWith("Cash movement exceeds"))) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Cash drawer changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/finance");
  return { success: "Cash movement recorded." };
}

export async function closeCashSessionAction(input: { sessionId: string; countedBalance: string; notes: string }) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({ sessionId: z.uuid(), countedBalance: z.string().regex(/^\d+(?:\.\d{1,2})?$/), notes: z.string().trim().max(300) }).safeParse(input);
  if (!parsed.success) return { error: "Enter a valid counted balance." };
  const counted = new Prisma.Decimal(parsed.data.countedBalance);
  const prisma = getPrisma();
  try {
    const closeResult = await prisma.$transaction(async (tx) => {
      const session = await tx.cashSession.findFirst({
        where: { id: parsed.data.sessionId, organizationId: user.organizationId, status: CashSessionStatus.OPEN, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        include: { movements: { select: { type: true, amount: true } } },
      });
      if (!session) throw new Error("Open cash drawer not found in your branch scope.");
      const expected = session.movements.reduce((balance, movement) => {
        if (["OPENING", "INCOME", "DEPOSIT"].includes(movement.type)) return balance.plus(movement.amount);
        if (["EXPENSE", "WITHDRAWAL", "CLOSING"].includes(movement.type)) return balance.minus(movement.amount);
        return balance.plus(movement.amount);
      }, new Prisma.Decimal(0));
      const delta = counted.minus(expected).toDecimalPlaces(2);
      const rules = await tx.workflowRule.findMany({
        where: {
          organizationId: user.organizationId,
          entityType: "CASH_SESSION_CLOSE",
          isActive: true,
          OR: [{ branchId: session.branchId }, { branchId: null }],
        },
        orderBy: { thresholdAmount: "desc" },
      });
      const approvalDecision = getFinanceApprovalDecision(rules, session.branchId, delta.abs());
      const requiresApproval = rules.length > 0 && approvalDecision.rule !== null;
      const updated = await tx.cashSession.updateMany({
        where: { id: session.id, status: CashSessionStatus.OPEN },
        data: {
          status: requiresApproval ? CashSessionStatus.PENDING_APPROVAL : CashSessionStatus.CLOSED,
          expectedBalance: expected,
          countedBalance: counted,
          difference: delta,
          closedAt: requiresApproval ? null : new Date(),
          closedById: requiresApproval ? null : user.id,
          notes: parsed.data.notes || session.notes,
        },
      });
      if (updated.count !== 1) throw new Error("Cash drawer was closed concurrently. Refresh and retry.");
      if (requiresApproval) {
        await tx.workflowRequest.create({
          data: {
            organizationId: user.organizationId,
            branchId: session.branchId,
            ruleId: approvalDecision.rule?.id,
            entityType: "CASH_SESSION_CLOSE",
            entityId: session.id,
            title: `Cash close · ${session.registerName} · expected ${expected.toFixed(2)}, counted ${counted.toFixed(2)}, variance ${delta.toFixed(2)}`,
            amount: delta.abs(),
            approverPermission: approvalDecision.rule?.approverPermission ?? "approve_finance_entries",
            requestedById: user.id,
          },
        });
      } else {
        await tx.cashMovement.create({ data: { sessionId: session.id, actorId: user.id, type: CashMovementType.CLOSING, amount: new Prisma.Decimal(0), description: `Expected ${expected.toFixed(2)}, counted ${counted.toFixed(2)}.` } });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: requiresApproval ? "cash_session.close_requested" : "cash_session.closed",
          entity: "CashSession",
          entityId: session.id,
          branchId: session.branchId,
          metadata: { registerName: session.registerName, expected: expected.toFixed(2), counted: counted.toFixed(2), difference: delta.toFixed(2), status: requiresApproval ? "PENDING_APPROVAL" : "CLOSED" },
        },
      });
      return { difference: delta, requiresApproval };
    }, { isolationLevel: "Serializable" });
    revalidatePath("/finance");
    if (closeResult.requiresApproval) revalidatePath("/workflow-center");
    return {
      success: closeResult.requiresApproval
        ? `Cash drawer close submitted for approval. Variance: ${closeResult.difference.toFixed(2)}.`
        : `Cash drawer closed. Variance: ${closeResult.difference.toFixed(2)}.`,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Cash drawer changed concurrently. Refresh and retry." };
    if (error instanceof Error && (error.message.startsWith("Open cash drawer") || error.message.startsWith("Cash drawer was closed"))) return { error: error.message };
    throw error;
  }
}

const defaultAccounts = [
  ["1000", "Cash on hand", "ASSET"], ["1010", "Bank accounts", "ASSET"], ["1100", "Customer receivables", "ASSET"], ["1110", "Input tax receivable", "ASSET"],
  ["1200", "Inventory", "ASSET"], ["2000", "Supplier payables", "LIABILITY"], ["2100", "Output tax payable", "LIABILITY"], ["2200", "Customer advances", "LIABILITY"], ["3000", "Owner equity", "EQUITY"],
  ["4000", "Sales revenue", "INCOME"], ["4100", "Other income", "INCOME"], ["4200", "Sales returns and allowances", "INCOME"], ["5000", "Cost of goods sold", "EXPENSE"],
  ["6000", "Operating expenses", "EXPENSE"],
] as const;

export async function initializeAccountingAction() {
  const user = await requirePermission("manage_accounting");
  const prisma = getPrisma();
  await prisma.$transaction(async (tx) => {
    await tx.account.createMany({
      data: defaultAccounts.map(([code, name, type]) => ({ organizationId: user.organizationId, code, name, type: type as AccountType })),
      skipDuplicates: true,
    });
    const year = new Date().getUTCFullYear();
    const startsAt = new Date(Date.UTC(year, 0, 1));
    const endsAt = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
    await tx.fiscalPeriod.upsert({
      where: { organizationId_name: { organizationId: user.organizationId, name: String(year) } },
      create: { organizationId: user.organizationId, name: String(year), startsAt, endsAt },
      update: {},
    });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "accounting.defaults_initialized", entity: "Organization", entityId: user.organizationId } });
  });
  revalidatePath("/accounting");
  return { success: "Standard chart of accounts and the current fiscal period are ready." };
}

export async function createAccountAction(input: { code: string; name: string; type: string }) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.object({ code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9.-]+$/), name: z.string().trim().min(2).max(100), type: z.nativeEnum(AccountType) }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the account details." };
  const prisma = getPrisma();
  try {
    const account = await prisma.account.create({ data: { organizationId: user.organizationId, ...parsed.data } });
    await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "account.created", entity: "Account", entityId: account.id } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "An account with this code already exists." };
    throw error;
  }
  revalidatePath("/accounting");
  return { success: "Account created." };
}

export async function saveFinanceAccountingRuleAction(input: {
  branchId: string; entryType: string; category: string; debitAccountId: string; creditAccountId: string;
}) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.object({
    branchId: z.union([z.uuid(), z.literal("")]),
    entryType: z.nativeEnum(FinanceEntryType),
    category: z.string().trim().min(2).max(80),
    debitAccountId: z.uuid(),
    creditAccountId: z.uuid(),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the accounting mapping." };
  if (parsed.data.debitAccountId === parsed.data.creditAccountId) return { error: "Debit and credit accounts must be different." };
  const prisma = getPrisma();
  const [branch, accounts] = await Promise.all([
    parsed.data.branchId ? prisma.branch.findFirst({ where: branchScope(user, parsed.data.branchId), select: { id: true } }) : Promise.resolve(null),
    prisma.account.findMany({
      where: { id: { in: [parsed.data.debitAccountId, parsed.data.creditAccountId] }, organizationId: user.organizationId, isActive: true },
      select: { id: true, type: true },
    }),
  ]);
  if (parsed.data.branchId && !branch) return { error: "Select a branch within your access." };
  const debitAccount = accounts.find((account) => account.id === parsed.data.debitAccountId);
  const creditAccount = accounts.find((account) => account.id === parsed.data.creditAccountId);
  if (!debitAccount || !creditAccount) return { error: "Select active accounts from this organization." };
  const expectedDebitType = parsed.data.entryType === FinanceEntryType.EXPENSE ? AccountType.EXPENSE : AccountType.ASSET;
  const expectedCreditType = parsed.data.entryType === FinanceEntryType.EXPENSE ? AccountType.ASSET : AccountType.INCOME;
  if (debitAccount.type !== expectedDebitType || creditAccount.type !== expectedCreditType) {
    return { error: `For ${parsed.data.entryType.toLowerCase()} entries, map a ${expectedDebitType.toLowerCase()} debit and ${expectedCreditType.toLowerCase()} credit.` };
  }
  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.financeAccountingRule.findFirst({
        where: {
          organizationId: user.organizationId,
          branchId: branch?.id ?? null,
          entryType: parsed.data.entryType,
          category: parsed.data.category,
        },
        select: { id: true },
      });
      const rule = existing
        ? await tx.financeAccountingRule.update({
          where: { id: existing.id },
          data: { debitAccountId: debitAccount.id, creditAccountId: creditAccount.id, createdById: user.id, isActive: true },
        })
        : await tx.financeAccountingRule.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch?.id ?? null,
            createdById: user.id,
            entryType: parsed.data.entryType,
            category: parsed.data.category,
            debitAccountId: debitAccount.id,
            creditAccountId: creditAccount.id,
          },
        });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: existing ? "accounting.finance_mapping_updated" : "accounting.finance_mapping_created",
          entity: "FinanceAccountingRule",
          entityId: rule.id,
          branchId: branch?.id,
          metadata: { entryType: rule.entryType, category: rule.category, debitAccountId: rule.debitAccountId, creditAccountId: rule.creditAccountId },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "This accounting mapping already exists. Refresh and edit it instead." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Accounting mappings changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/accounting");
  revalidatePath("/finance");
  return { success: "Finance accounting mapping saved." };
}

export async function createJournalEntryAction(input: {
  branchId: string; periodId: string; entryDate: string; description: string;
  lines: { accountId: string; description: string; debit: string; credit: string }[];
}) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.object({
    branchId: z.union([z.uuid(), z.literal("")]),
    periodId: z.uuid(),
    entryDate: z.iso.date(),
    description: z.string().trim().min(3).max(300),
    lines: z.array(z.object({ accountId: z.uuid(), description: z.string().trim().max(160), debit: z.string().regex(/^\d+(?:\.\d{1,2})?$/), credit: z.string().regex(/^\d+(?:\.\d{1,2})?$/) })).min(2).max(20),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the journal entry." };
  const debit = parsed.data.lines.reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0)).toDecimalPlaces(2);
  const credit = parsed.data.lines.reduce((sum, line) => sum.plus(line.credit), new Prisma.Decimal(0)).toDecimalPlaces(2);
  if (!debit.greaterThan(0) || !debit.equals(credit)) return { error: "Journal entry must have equal, non-zero debit and credit totals." };
  if (parsed.data.lines.some((line) => (Number(line.debit) > 0) === (Number(line.credit) > 0))) return { error: "Each line must contain either a debit or a credit, not both or neither." };
  const prisma = getPrisma();
  const [branch, accounts] = await Promise.all([
    parsed.data.branchId ? prisma.branch.findFirst({ where: branchScope(user, parsed.data.branchId), select: { id: true } }) : Promise.resolve(null),
    prisma.account.findMany({ where: { id: { in: parsed.data.lines.map((line) => line.accountId) }, organizationId: user.organizationId, isActive: true }, select: { id: true } }),
  ]);
  const entryDate = new Date(`${parsed.data.entryDate}T00:00:00.000Z`);
  if (parsed.data.branchId && !branch) return { error: "Select a branch within your access." };
  if (accounts.length !== new Set(parsed.data.lines.map((line) => line.accountId)).size) return { error: "One or more selected accounts are unavailable." };
  const number = `JE-${new Date().getUTCFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  let entry: { number: string };
  try {
    entry = await prisma.$transaction(async (tx) => {
      const period = await tx.fiscalPeriod.findFirst({ where: { id: parsed.data.periodId, organizationId: user.organizationId, status: FiscalPeriodStatus.OPEN }, select: { id: true, startsAt: true, endsAt: true } });
      if (!period || entryDate < period.startsAt || entryDate > period.endsAt) throw new Error("Select an open fiscal period containing the journal date.");
      const created = await tx.journalEntry.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch?.id ?? null,
          periodId: period.id,
          createdById: user.id,
          number,
          entryDate,
          description: parsed.data.description,
          lines: { create: parsed.data.lines.map((line) => ({ accountId: line.accountId, description: line.description || null, debit: line.debit, credit: line.credit })) },
        },
      });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "journal_entry.created", entity: "JournalEntry", entityId: created.id, branchId: branch?.id ?? null, metadata: { debit: debit.toFixed(2), credit: credit.toFixed(2) } } });
      return created;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The fiscal period changed concurrently. Refresh and retry." };
    if (error instanceof Error && error.message === "Select an open fiscal period containing the journal date.") return { error: error.message };
    throw error;
  }
  revalidatePath("/accounting");
  revalidatePath("/reports");
  return { success: `Balanced journal ${entry.number} saved as draft.` };
}

export async function postJournalEntryAction(entryId: string) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.uuid().safeParse(entryId);
  if (!parsed.success) return { error: "Select a valid journal entry." };
  const prisma = getPrisma();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const entry = await tx.journalEntry.findFirst({
        where: { id: parsed.data, organizationId: user.organizationId, status: JournalEntryStatus.DRAFT },
        include: { period: true, lines: { select: { debit: true, credit: true } } },
      });
      if (!entry || entry.period.status !== FiscalPeriodStatus.OPEN) throw new Error("Draft entry or open fiscal period not found.");
      const debit = entry.lines.reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0));
      const credit = entry.lines.reduce((sum, line) => sum.plus(line.credit), new Prisma.Decimal(0));
      if (!debit.greaterThan(0) || !debit.equals(credit)) throw new Error("Journal entry is not balanced.");
      const updated = await tx.journalEntry.updateMany({ where: { id: entry.id, status: JournalEntryStatus.DRAFT }, data: { status: JournalEntryStatus.POSTED, postedById: user.id, postedAt: new Date() } });
      if (updated.count !== 1) throw new Error("Journal entry changed concurrently.");
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "journal_entry.posted", entity: "JournalEntry", entityId: entry.id, branchId: entry.branchId } });
      return entry.number;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/accounting");
    revalidatePath("/reports");
    return { success: `Journal ${result} posted. Posted entries are immutable.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Journal entry changed concurrently. Refresh and retry." };
    if (error instanceof Error && ["Draft entry or open fiscal period not found.", "Journal entry is not balanced.", "Journal entry changed concurrently."].includes(error.message)) return { error: error.message };
    throw error;
  }
}

export async function closeFiscalPeriodAction(periodId: string) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.uuid().safeParse(periodId);
  if (!parsed.success) return { error: "Select a valid fiscal period." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const drafts = await tx.journalEntry.count({ where: { organizationId: user.organizationId, periodId: parsed.data, status: JournalEntryStatus.DRAFT } });
      if (drafts) throw new Error(`Post or void ${drafts} draft journal entries before closing this period.`);
      const period = await tx.fiscalPeriod.updateMany({ where: { id: parsed.data, organizationId: user.organizationId, status: FiscalPeriodStatus.OPEN }, data: { status: FiscalPeriodStatus.CLOSED, closedAt: new Date() } });
      if (period.count !== 1) throw new Error("Open fiscal period not found.");
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "fiscal_period.closed", entity: "FiscalPeriod", entityId: parsed.data } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Fiscal period changed concurrently. Refresh and retry." };
    if (error instanceof Error && (error.message.startsWith("Post or void") || error.message === "Open fiscal period not found.")) return { error: error.message };
    throw error;
  }
  revalidatePath("/accounting");
  return { success: "Fiscal period closed. Posted journals remain unchanged." };
}

export async function updateEmployeeProfileAction(input: {
  employeeId: string; branchId: string; managerId: string; department: string;
  fullName: string; email: string; position: string; phone: string; address: string; countryCode: string;
  emergencyContactName: string; emergencyContactPhone: string; photoUrl: string; status: string;
  nationalIdNumber: string; contractType: string; contractNumber: string; contractStartDate: string; contractEndDate: string;
  salary: string; salaryCurrencyCode: string; payFrequency: string;
}) {
  const user = await requirePermission("manage_employees");
  const parsed = z.object({
    employeeId: z.uuid(), branchId: z.uuid(), managerId: z.union([z.uuid(), z.literal("")]),
    department: z.string().trim().max(80), fullName: z.string().trim().min(2).max(120),
    email: z.union([z.literal(""), z.email().transform((value) => value.toLowerCase())]),
    position: z.string().trim().min(2).max(100),
    phone: z.string().trim().max(32), address: z.string().trim().max(250),
    countryCode: z.union([z.string().trim().length(2).transform((value) => value.toUpperCase()), z.literal("")]),
    emergencyContactName: z.string().trim().max(120), emergencyContactPhone: z.string().trim().max(32),
    photoUrl: z.union([z.literal(""), z.url().refine((value) => new URL(value).protocol === "https:")]),
    nationalIdNumber: z.string().trim().max(80),
    contractType: z.enum(["", "PERMANENT", "FIXED_TERM", "TEMPORARY", "APPRENTICESHIP", "CONTRACTOR"]),
    contractNumber: z.string().trim().max(80),
    contractStartDate: z.union([z.literal(""), z.iso.date()]),
    contractEndDate: z.union([z.literal(""), z.iso.date()]),
    salary: z.union([z.literal(""), z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/)]),
    salaryCurrencyCode: z.union([z.literal(""), z.string().trim().length(3).transform((value) => value.toUpperCase())]),
    payFrequency: z.enum(["", "MONTHLY", "BIWEEKLY", "WEEKLY", "HOURLY"]),
    status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review employee details." };
  if (parsed.data.contractStartDate && parsed.data.contractEndDate &&
    parsed.data.contractEndDate < parsed.data.contractStartDate) return { error: "Contract end date cannot be before its start date." };
  if (parsed.data.salary && Number(parsed.data.salary) <= 0) return { error: "Enter a salary greater than zero or leave it blank." };
  if (parsed.data.salary && !parsed.data.salaryCurrencyCode) return { error: "Choose the salary currency." };
  const prisma = getPrisma();
  const [employee, branch, manager] = await Promise.all([
    prisma.employee.findFirst({ where: { id: parsed.data.employeeId, branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }, include: { user: true }, }),
    prisma.branch.findFirst({ where: branchScope(user, parsed.data.branchId), select: { id: true } }),
    parsed.data.managerId ? prisma.employee.findFirst({ where: { id: parsed.data.managerId, branchId: parsed.data.branchId, status: "ACTIVE" }, select: { id: true } }) : Promise.resolve(null),
  ]);
  if (!employee || !branch) return { error: "Employee or destination branch is outside your access." };
  if (parsed.data.managerId && (!manager || manager.id === employee.id)) return { error: "Select an active, different manager at the destination branch." };
  try {
  await prisma.$transaction(async (tx) => {
    const department = parsed.data.department
      ? await tx.department.upsert({
        where: { organizationId_name: { organizationId: user.organizationId, name: parsed.data.department } },
        create: { organizationId: user.organizationId, name: parsed.data.department },
        update: {},
        select: { id: true },
      })
      : null;
    await tx.employee.update({
      where: { id: employee.id },
      data: {
        branchId: branch.id, departmentId: department?.id ?? null, managerId: manager?.id ?? null,
        fullName: parsed.data.fullName, email: parsed.data.email || null, position: parsed.data.position, phone: parsed.data.phone || null, address: parsed.data.address || null,
        countryCode: parsed.data.countryCode || null, emergencyContactName: parsed.data.emergencyContactName || null,
        emergencyContactPhone: parsed.data.emergencyContactPhone || null, photoUrl: parsed.data.photoUrl || null, status: parsed.data.status,
        nationalIdNumber: parsed.data.nationalIdNumber || null,
        contractType: parsed.data.contractType || null,
        contractNumber: parsed.data.contractNumber || null,
        contractStartDate: parsed.data.contractStartDate ? new Date(`${parsed.data.contractStartDate}T00:00:00.000Z`) : null,
        contractEndDate: parsed.data.contractEndDate ? new Date(`${parsed.data.contractEndDate}T00:00:00.000Z`) : null,
        salary: parsed.data.salary || null,
        salaryCurrencyCode: parsed.data.salaryCurrencyCode || null,
        payFrequency: parsed.data.payFrequency || null,
      },
    });
    if (employee.userId) await tx.user.update({ where: { id: employee.userId }, data: { fullName: parsed.data.fullName, ...(parsed.data.email ? { email: parsed.data.email } : {}), status: parsed.data.status, phone: parsed.data.phone || null } });
    if (employee.userId && parsed.data.branchId !== employee.branchId) {
      await tx.userBranchAccess.deleteMany({ where: { userId: employee.userId, branchId: employee.branchId } });
      await tx.userBranchAccess.upsert({
        where: { userId_branchId: { userId: employee.userId, branchId: branch.id } },
        create: { userId: employee.userId, branchId: branch.id },
        update: {},
      });
      await tx.branch.updateMany({ where: { managerId: employee.id }, data: { managerId: null } });
      await tx.branch.updateMany({ where: { deputyManagerId: employee.id }, data: { deputyManagerId: null } });
    }
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "employee.profile_updated", entity: "Employee", entityId: employee.id, branchId: branch.id, metadata: { position: parsed.data.position, status: parsed.data.status } } });
  });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "That email address or employee number is already in use." };
    throw error;
  }
  revalidatePath("/hr");
  revalidatePath("/users");
  revalidatePath("/branches");
  return { success: "Employee profile updated." };
}

export async function linkEmployeeUserAction(input: { employeeId: string; userId: string }) {
  const actor = await requirePermission("manage_employees");
  await requirePermission("manage_roles");
  const parsed = z.object({ employeeId: z.uuid(), userId: z.union([z.uuid(), z.literal("")]) }).safeParse(input);
  if (!parsed.success) return { error: "Select an employee and account." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const employee = await tx.employee.findFirst({
        where: { id: parsed.data.employeeId, branch: { organizationId: actor.organizationId, ...(!actor.scopeAllBranches ? { id: { in: actor.branchIds } } : {}) } },
        select: { id: true, branchId: true, userId: true },
      });
      if (!employee) throw new Error("Employee is outside your branch access.");
      if (!parsed.data.userId) {
        await tx.employee.update({ where: { id: employee.id }, data: { userId: null } });
        await tx.auditLog.create({ data: { organizationId: actor.organizationId, actorId: actor.id, action: "employee.account_unlinked", entity: "Employee", entityId: employee.id, branchId: employee.branchId } });
        return;
      }
      const targetUser = await tx.user.findFirst({
        where: { id: parsed.data.userId, organizationId: actor.organizationId, status: "ACTIVE" },
        select: { id: true, email: true },
      });
      if (!targetUser) throw new Error("Select an active account in this organization.");
      const approvedRequest = await tx.accountRequest.findFirst({
        where: {
          organizationId: actor.organizationId,
          email: targetUser.email,
          status: "APPROVED",
          assignedBranchId: employee.branchId,
        },
        select: { id: true },
      });
      if (!approvedRequest) throw new Error("Only an active account from an approved request assigned to this branch can be linked.");
      const linked = await tx.employee.findFirst({
        where: { userId: targetUser.id, id: { not: employee.id }, status: { in: ["ACTIVE", "INACTIVE", "SUSPENDED"] } },
        select: { id: true },
      });
      if (linked) throw new Error("This system account is already linked to another employee.");
      await tx.employee.update({ where: { id: employee.id }, data: { userId: targetUser.id } });
      await tx.userBranchAccess.upsert({
        where: { userId_branchId: { userId: targetUser.id, branchId: employee.branchId } },
        create: { userId: targetUser.id, branchId: employee.branchId },
        update: {},
      });
      await tx.auditLog.create({ data: { organizationId: actor.organizationId, actorId: actor.id, action: "employee.account_linked", entity: "Employee", entityId: employee.id, branchId: employee.branchId, metadata: { userId: targetUser.id } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "This system account is already linked to an employee." };
    if (error instanceof Error && (
      error.message.startsWith("Employee is outside") ||
      error.message.startsWith("Select an active account") ||
      error.message.startsWith("Only an active account from an approved request") ||
      error.message.startsWith("This system account")
    )) return { error: error.message };
    throw error;
  }
  const persistedEmployee = await prisma.employee.findFirst({ where: { id: parsed.data.employeeId, branch: { organizationId: actor.organizationId } }, select: { userId: true } });
  if (!persistedEmployee || persistedEmployee.userId !== (parsed.data.userId || null)) return { error: "The account link could not be verified. Refresh the employee and try again." };
  revalidatePath("/hr");
  revalidatePath("/users");
  revalidatePath("/branches");
  return { success: parsed.data.userId ? "Employee account linked." : "Employee account unlinked." };
}

export async function createEmployeeAction(input: {
  employeeNumber: string; fullName: string; email: string; branchId: string; managerId: string;
  department: string; position: string; phone: string; joiningDate: string;
}) {
  const user = await requirePermission("manage_employees");
  const parsed = z.object({
    employeeNumber: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9._-]+$/),
    fullName: z.string().trim().min(2).max(120),
    email: z.union([z.literal(""), z.email().transform((value) => value.toLowerCase())]),
    branchId: z.uuid(), managerId: z.union([z.uuid(), z.literal("")]), department: z.string().trim().max(80),
    position: z.string().trim().min(2).max(100), phone: z.string().trim().max(32), joiningDate: z.iso.date(),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the employee details." };
  const prisma = getPrisma();
  const [branch, manager] = await Promise.all([
    prisma.branch.findFirst({ where: branchScope(user, parsed.data.branchId), select: { id: true } }),
    parsed.data.managerId ? prisma.employee.findFirst({ where: { id: parsed.data.managerId, branchId: parsed.data.branchId, status: "ACTIVE" }, select: { id: true } }) : Promise.resolve(null),
  ]);
  if (!branch) return { error: "Select a branch within your access." };
  if (parsed.data.managerId && !manager) return { error: "Select an active manager in the selected branch." };
  try {
    await prisma.$transaction(async (tx) => {
      const department = parsed.data.department
        ? await tx.department.upsert({
          where: { organizationId_name: { organizationId: user.organizationId, name: parsed.data.department } },
          create: { organizationId: user.organizationId, name: parsed.data.department },
          update: {},
          select: { id: true },
        })
        : null;
      const employee = await tx.employee.create({
        data: {
          employeeNumber: parsed.data.employeeNumber, fullName: parsed.data.fullName, email: parsed.data.email || null,
          branchId: branch.id, managerId: manager?.id ?? null, departmentId: department?.id ?? null,
          position: parsed.data.position, phone: parsed.data.phone || null,
          joiningDate: new Date(`${parsed.data.joiningDate}T00:00:00.000Z`),
        },
      });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "employee.created", entity: "Employee", entityId: employee.id, branchId: branch.id, metadata: { employeeNumber: employee.employeeNumber, position: employee.position } } });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "That employee number is already in use." };
    throw error;
  }
  revalidatePath("/hr");
  revalidatePath("/branches");
  return { success: "Employee profile created. Create a system account separately when access is required." };
}

export async function createEmployeeShiftAction(input: { employeeId: string; startsAt: string; endsAt: string; breakMinutes: string; notes: string }) {
  const user = await requirePermission("manage_employees");
  const parsed = z.object({
    employeeId: z.uuid(), startsAt: z.iso.datetime(), endsAt: z.iso.datetime(),
    breakMinutes: z.coerce.number().int().min(0).max(240), notes: z.string().trim().max(250),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the shift schedule." };
  const startsAt = new Date(parsed.data.startsAt);
  const endsAt = new Date(parsed.data.endsAt);
  if (endsAt <= startsAt) return { error: "Shift end must be later than its start." };
  const durationMinutes = (endsAt.getTime() - startsAt.getTime()) / 60000;
  if (parsed.data.breakMinutes >= durationMinutes) return { error: "Break time must be shorter than the shift." };
  const prisma = getPrisma();
  const employee = await prisma.employee.findFirst({
    where: { id: parsed.data.employeeId, status: "ACTIVE", branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } },
    select: { id: true, branchId: true },
  });
  if (!employee) return { error: "Employee is outside your branch access or inactive." };
  let shift: { id: string };
  try {
    shift = await prisma.$transaction(async (tx) => {
      const overlap = await tx.employeeShift.findFirst({
        where: { employeeId: employee.id, status: "SCHEDULED", startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        select: { id: true },
      });
      if (overlap) throw new Error("This employee already has an overlapping scheduled shift.");
      const created = await tx.employeeShift.create({
        data: { organizationId: user.organizationId, branchId: employee.branchId, employeeId: employee.id, createdById: user.id, startsAt, endsAt, breakMinutes: parsed.data.breakMinutes, notes: parsed.data.notes || null },
      });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "employee.shift_scheduled", entity: "EmployeeShift", entityId: created.id, branchId: employee.branchId } });
      return created;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Shift schedule changed concurrently. Refresh and retry." };
    if (error instanceof Error && error.message === "This employee already has an overlapping scheduled shift.") return { error: error.message };
    throw error;
  }
  revalidatePath("/hr");
  return { success: "Employee shift scheduled.", shiftId: shift.id };
}

export async function cancelEmployeeShiftAction(shiftId: string) {
  const user = await requirePermission("manage_employees");
  const parsed = z.uuid().safeParse(shiftId);
  if (!parsed.success) return { error: "Select a valid scheduled shift." };
  const prisma = getPrisma();
  const shift = await prisma.employeeShift.findFirst({
    where: { id: parsed.data, organizationId: user.organizationId, status: "SCHEDULED", branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
    select: { id: true, branchId: true },
  });
  if (!shift) return { error: "Scheduled shift not found in your branch scope." };
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.employeeShift.updateMany({ where: { id: shift.id, status: "SCHEDULED" }, data: { status: "CANCELLED" } });
    if (updated.count !== 1) return false;
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "employee.shift_cancelled", entity: "EmployeeShift", entityId: shift.id, branchId: shift.branchId } });
    return true;
  });
  if (!result) return { error: "The shift changed concurrently. Refresh and retry." };
  revalidatePath("/hr");
  return { success: "Shift cancelled." };
}

export async function recordAttendanceAction(input: { employeeId: string; workDate: string; checkIn: string; checkOut: string; status: string; notes: string }) {
  const user = await requirePermission("manage_employees");
  const parsed = z.object({
    employeeId: z.uuid(), workDate: z.iso.date(), checkIn: z.union([z.iso.datetime(), z.literal("")]),
    checkOut: z.union([z.iso.datetime(), z.literal("")]), status: z.enum(["PRESENT", "LATE", "ABSENT", "REMOTE", "LEAVE"]),
    notes: z.string().trim().max(250),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the attendance record." };
  const prisma = getPrisma();
  const employee = await prisma.employee.findFirst({
    where: { id: parsed.data.employeeId, status: "ACTIVE", branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } },
    select: { id: true, branchId: true },
  });
  if (!employee) return { error: "Employee is outside your branch access." };
  const checkIn = parsed.data.checkIn ? new Date(parsed.data.checkIn) : null;
  const checkOut = parsed.data.checkOut ? new Date(parsed.data.checkOut) : null;
  if (checkIn && checkOut && checkOut <= checkIn) return { error: "Check-out must be later than check-in." };
  await prisma.attendance.upsert({
    where: { employeeId_workDate: { employeeId: employee.id, workDate: new Date(`${parsed.data.workDate}T00:00:00.000Z`) } },
    create: { organizationId: user.organizationId, branchId: employee.branchId, employeeId: employee.id, workDate: new Date(`${parsed.data.workDate}T00:00:00.000Z`), checkIn, checkOut, status: parsed.data.status, notes: parsed.data.notes || null, recordedById: user.id },
    update: { checkIn, checkOut, status: parsed.data.status, notes: parsed.data.notes || null, recordedById: user.id },
  });
  await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "attendance.recorded", entity: "Attendance", branchId: employee.branchId, metadata: { employeeId: employee.id, workDate: parsed.data.workDate, status: parsed.data.status } } });
  revalidatePath("/hr");
  revalidatePath("/reports");
  return { success: "Attendance recorded." };
}

export async function requestLeaveAction(input: { employeeId: string; startsAt: string; endsAt: string; reason: string }) {
  const user = await requirePermission("manage_employees");
  const parsed = z.object({ employeeId: z.uuid(), startsAt: z.iso.date(), endsAt: z.iso.date(), reason: z.string().trim().min(4).max(500) }).safeParse(input);
  if (!parsed.success) return { error: "Review the leave request." };
  const startsAt = new Date(`${parsed.data.startsAt}T00:00:00.000Z`);
  const endsAt = new Date(`${parsed.data.endsAt}T00:00:00.000Z`);
  if (endsAt < startsAt) return { error: "Leave end date cannot be before its start date." };
  const prisma = getPrisma();
  const employee = await prisma.employee.findFirst({ where: { id: parsed.data.employeeId, branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }, select: { id: true } });
  if (!employee) return { error: "Employee is outside your branch access." };
  const leave = await prisma.leaveRequest.create({ data: { organizationId: user.organizationId, employeeId: employee.id, startsAt, endsAt, reason: parsed.data.reason } });
  await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "leave.requested", entity: "LeaveRequest", entityId: leave.id } });
  revalidatePath("/hr");
  return { success: "Leave request submitted." };
}

export async function reviewLeaveRequestAction(input: { requestId: string; status: "APPROVED" | "REJECTED"; reviewerNote: string }) {
  const user = await requirePermission("manage_employees");
  const parsed = z.object({ requestId: z.uuid(), status: z.enum(["APPROVED", "REJECTED"]), reviewerNote: z.string().trim().max(300) }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid leave decision." };
  const prisma = getPrisma();
  const request = await prisma.leaveRequest.findFirst({ where: { id: parsed.data.requestId, organizationId: user.organizationId, status: "PENDING", employee: { branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } } }, select: { id: true, employeeId: true, startsAt: true, endsAt: true } });
  if (!request) return { error: "Pending leave request not found in your branch scope." };
  await prisma.$transaction(async (tx) => {
    await tx.leaveRequest.update({ where: { id: request.id }, data: { status: parsed.data.status, reviewerNote: parsed.data.reviewerNote || null, reviewedById: user.id, reviewedAt: new Date() } });
    if (parsed.data.status === "APPROVED") {
      for (let date = new Date(request.startsAt); date <= request.endsAt; date.setUTCDate(date.getUTCDate() + 1)) {
        await tx.attendance.upsert({
          where: { employeeId_workDate: { employeeId: request.employeeId, workDate: new Date(date) } },
          create: {
            organizationId: user.organizationId,
            branchId: (await tx.employee.findUniqueOrThrow({ where: { id: request.employeeId }, select: { branchId: true } })).branchId,
            employeeId: request.employeeId, workDate: new Date(date), status: "LEAVE", notes: `Approved leave ${request.id}`, recordedById: user.id,
          },
          update: { status: "LEAVE", notes: `Approved leave ${request.id}`, recordedById: user.id },
        });
      }
    }
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: `leave.${parsed.data.status.toLowerCase()}`, entity: "LeaveRequest", entityId: request.id, metadata: { reviewerNote: parsed.data.reviewerNote } } });
  });
  revalidatePath("/hr");
  revalidatePath("/reports");
  return { success: `Leave request ${parsed.data.status.toLowerCase()}.` };
}

export async function createPerformanceReviewAction(input: { employeeId: string; periodStart: string; periodEnd: string; salesTarget: string; serviceQuality: string; punctuality: string; completedOrders: string; notes: string }) {
  const user = await requirePermission("manage_employees");
  const parsed = z.object({
    employeeId: z.uuid(), periodStart: z.iso.date(), periodEnd: z.iso.date(),
    salesTarget: z.string().regex(/^\d+(?:\.\d{1,2})?$/), serviceQuality: z.coerce.number().int().min(1).max(5),
    punctuality: z.coerce.number().int().min(1).max(5), completedOrders: z.coerce.number().int().min(0).max(10000), notes: z.string().trim().max(1000),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the employee performance review." };
  const start = new Date(`${parsed.data.periodStart}T00:00:00.000Z`);
  const end = new Date(`${parsed.data.periodEnd}T00:00:00.000Z`);
  if (end < start) return { error: "Review end date cannot precede the start date." };
  const prisma = getPrisma();
  const employee = await prisma.employee.findFirst({ where: { id: parsed.data.employeeId, branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }, select: { id: true, branchId: true } });
  if (!employee) return { error: "Employee is outside your branch access." };
  const sales = await prisma.sale.aggregate({
    where: { organizationId: user.organizationId, branchId: employee.branchId, createdAt: { gte: start, lt: new Date(end.getTime() + 86400000) } },
    _sum: { total: true }, _count: { _all: true },
  });
  const review = await prisma.performanceReview.create({
    data: {
      organizationId: user.organizationId, employeeId: employee.id, createdById: user.id, periodStart: start, periodEnd: end,
      metrics: { salesTarget: parsed.data.salesTarget, branchSales: sales._sum.total?.toString() ?? "0", branchSaleCount: sales._count._all, serviceQuality: parsed.data.serviceQuality, punctuality: parsed.data.punctuality, completedOrders: parsed.data.completedOrders },
      notes: parsed.data.notes || null,
    },
  });
  await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "performance.review_created", entity: "PerformanceReview", entityId: review.id, branchId: employee.branchId } });
  revalidatePath("/hr");
  return { success: "Performance review saved. Treat metrics as coaching context, not a standalone disciplinary decision." };
}

export async function createFiscalPeriodAction(input: { name: string; startsAt: string; endsAt: string }) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.object({ name: z.string().trim().min(2).max(30), startsAt: z.iso.date(), endsAt: z.iso.date() }).safeParse(input);
  if (!parsed.success) return { error: "Enter a valid fiscal period." };
  const startsAt = new Date(`${parsed.data.startsAt}T00:00:00.000Z`);
  const endsAt = new Date(`${parsed.data.endsAt}T23:59:59.999Z`);
  if (endsAt < startsAt) return { error: "Period end must be on or after the start date." };
  const prisma = getPrisma();
  try {
    await prisma.fiscalPeriod.create({ data: { organizationId: user.organizationId, name: parsed.data.name, startsAt, endsAt } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A fiscal period with this name already exists." };
    throw error;
  }
  await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "fiscal_period.created", entity: "FiscalPeriod", entityId: user.organizationId, metadata: { name: parsed.data.name } } });
  revalidatePath("/accounting");
  return { success: "Fiscal period created." };
}
