"use server";

import { revalidatePath } from "next/cache";
import { BankStatementLineStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

const bankAccountInput = z.object({
  id: z.union([z.uuid(), z.literal("")]).optional(),
  branchId: z.union([z.uuid(), z.literal("")]),
  name: z.string().trim().min(2).max(100),
  bankName: z.string().trim().max(100),
  accountLastFour: z.string().trim().regex(/^\d{0,4}$/),
  currencyCode: z.string().trim().regex(/^[A-Z]{3}$/),
  openingBalance: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),
});

export async function saveBankAccountAction(input: {
  id?: string;
  branchId: string;
  name: string;
  bankName: string;
  accountLastFour: string;
  currencyCode: string;
  openingBalance: string;
}) {
  const user = await requirePermission("manage_bank_accounts");
  const parsed = bankAccountInput.safeParse(input);
  if (!parsed.success) return { error: "Review the bank account details." };
  const prisma = getPrisma();
  const branchId = parsed.data.branchId || null;
  if (!branchId && !user.scopeAllBranches) return { error: "Only an organization administrator can manage organization-wide bank accounts." };
  if (branchId) {
    const branch = await prisma.branch.findFirst({
      where: {
        id: branchId,
        organizationId: user.organizationId,
        ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}),
      },
      select: { id: true },
    });
    if (!branch) return { error: "Select a branch within your access." };
  }
  try {
    if (parsed.data.id) {
      const updateResult = await prisma.$transaction(async (tx) => {
        const current = await tx.bankAccount.findFirst({
          where: { id: parsed.data.id, organizationId: user.organizationId },
          select: { id: true, branchId: true, openingBalance: true },
        });
        if (!current || (!current.branchId && !user.scopeAllBranches) || (current.branchId && !user.scopeAllBranches && !user.branchIds.includes(current.branchId))) {
          return { error: "Bank account is outside your branch access." };
        }
        if (!current.openingBalance.equals(parsed.data.openingBalance)
          && await tx.bankTransaction.count({ where: { bankAccountId: current.id } })) {
          return { error: "Opening balance cannot be changed after bank transactions are recorded." };
        }
        await tx.bankAccount.update({
          where: { id: current.id },
          data: {
            branchId,
            name: parsed.data.name,
            bankName: parsed.data.bankName || null,
            accountLastFour: parsed.data.accountLastFour || null,
            currencyCode: parsed.data.currencyCode,
            openingBalance: new Prisma.Decimal(parsed.data.openingBalance),
          },
        });
        return { error: null };
      }, { isolationLevel: "Serializable" });
      if (updateResult.error) return updateResult;
    } else {
      await prisma.bankAccount.create({
        data: {
          organizationId: user.organizationId,
          branchId,
          name: parsed.data.name,
          bankName: parsed.data.bankName || null,
          accountLastFour: parsed.data.accountLastFour || null,
          currencyCode: parsed.data.currencyCode,
          openingBalance: new Prisma.Decimal(parsed.data.openingBalance),
        },
      });
    }
    await prisma.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: parsed.data.id ? "bank_account.updated" : "bank_account.created",
        entity: "BankAccount",
        entityId: parsed.data.id || undefined,
        branchId,
        metadata: { name: parsed.data.name, currencyCode: parsed.data.currencyCode },
      },
    });
    revalidatePath("/bank-accounts");
    revalidatePath("/invoices");
    revalidatePath("/finance");
    return { success: parsed.data.id ? "Bank account updated." : "Bank account created." };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return { error: "An account with this name already exists in the selected scope." };
    }
    throw error;
  }
}

export async function setBankAccountActiveAction(input: { id: string; isActive: boolean }) {
  const user = await requirePermission("manage_bank_accounts");
  const parsed = z.object({ id: z.uuid(), isActive: z.boolean() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid bank account." };
  const prisma = getPrisma();
  const changed = await prisma.bankAccount.updateMany({
    where: {
      id: parsed.data.id,
      organizationId: user.organizationId,
      ...(user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }),
    },
    data: { isActive: parsed.data.isActive },
  });
  if (!changed.count) return { error: "Bank account is outside your branch access." };
  await prisma.auditLog.create({
    data: {
      organizationId: user.organizationId,
      actorId: user.id,
      action: parsed.data.isActive ? "bank_account.activated" : "bank_account.deactivated",
      entity: "BankAccount",
      entityId: parsed.data.id,
    },
  });
  revalidatePath("/bank-accounts");
  revalidatePath("/invoices");
  revalidatePath("/finance");
  return { success: parsed.data.isActive ? "Bank account activated." : "Bank account deactivated." };
}

export async function createBankStatementLineAction(input: {
  bankAccountId: string; occurredAt: string; amount: string; reference: string; description: string;
}) {
  const user = await requirePermission("manage_bank_accounts");
  const parsed = z.object({
    bankAccountId: z.uuid(),
    occurredAt: z.iso.date(),
    amount: z.string().regex(/^-?\d{1,12}(?:\.\d{1,2})?$/),
    reference: z.string().trim().max(100),
    description: z.string().trim().min(3).max(300),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the bank statement line." };
  const amount = new Prisma.Decimal(parsed.data.amount);
  if (amount.isZero()) return { error: "Statement amount cannot be zero." };
  const prisma = getPrisma();
  const account = await prisma.bankAccount.findFirst({
    where: {
      id: parsed.data.bankAccountId,
      organizationId: user.organizationId,
      isActive: true,
      ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }),
    },
    select: { id: true, branchId: true, name: true },
  });
  if (!account) return { error: "Bank account is outside your branch access or inactive." };
  const occurredAt = new Date(`${parsed.data.occurredAt}T00:00:00.000Z`);
  const line = await prisma.$transaction(async (tx) => {
    const created = await tx.bankStatementLine.create({
      data: {
        organizationId: user.organizationId,
        bankAccountId: account.id,
        importedById: user.id,
        occurredAt,
        amount,
        reference: parsed.data.reference || null,
        description: parsed.data.description,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "bank_statement.line_imported",
        entity: "BankStatementLine",
        entityId: created.id,
        branchId: account.branchId,
        metadata: { bankAccountId: account.id, accountName: account.name, amount: amount.toFixed(2), reference: parsed.data.reference },
      },
    });
    return created;
  });
  revalidatePath("/finance");
  return { success: "Bank statement line imported for reconciliation.", lineId: line.id };
}

export async function reconcileBankStatementLineAction(input: { lineId: string; bankTransactionId: string }) {
  const user = await requirePermission("manage_bank_accounts");
  const parsed = z.object({ lineId: z.uuid(), bankTransactionId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid statement line and bank transaction." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const line = await tx.bankStatementLine.findFirst({
        where: {
          id: parsed.data.lineId,
          organizationId: user.organizationId,
          status: BankStatementLineStatus.UNMATCHED,
          bankAccount: { organizationId: user.organizationId, ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }) },
        },
        select: { id: true, bankAccountId: true, amount: true, occurredAt: true, reference: true },
      });
      if (!line) throw new Error("Unmatched statement line was not found in your branch scope.");
      const dayStart = new Date(`${line.occurredAt.toISOString().slice(0, 10)}T00:00:00.000Z`);
      const dayEnd = new Date(dayStart.getTime() + 86400000);
      const transaction = await tx.bankTransaction.findFirst({
        where: {
          id: parsed.data.bankTransactionId,
          organizationId: user.organizationId,
          bankAccountId: line.bankAccountId,
          statementLine: null,
          amount: line.amount,
          occurredAt: { gte: dayStart, lt: dayEnd },
          ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
        },
        select: { id: true },
      });
      if (!transaction) throw new Error("Choose an unmatched transaction with the same account, date, and amount.");
      const updated = await tx.bankStatementLine.updateMany({
        where: { id: line.id, status: BankStatementLineStatus.UNMATCHED },
        data: { status: BankStatementLineStatus.MATCHED, matchedTransactionId: transaction.id, matchedById: user.id, matchedAt: new Date() },
      });
      if (updated.count !== 1) throw new Error("Statement line was reconciled concurrently. Refresh and retry.");
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "bank_statement.line_matched",
          entity: "BankStatementLine",
          entityId: line.id,
          metadata: { bankTransactionId: transaction.id, reference: line.reference },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Unmatched statement") || error.message.startsWith("Choose an unmatched") || error.message.startsWith("Statement line was reconciled"))) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Bank reconciliation changed concurrently. Refresh and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "This bank transaction is already matched to a statement line." };
    throw error;
  }
  revalidatePath("/finance");
  return { success: "Bank statement line reconciled." };
}
