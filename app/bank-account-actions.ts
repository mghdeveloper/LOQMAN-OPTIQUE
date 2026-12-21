"use server";

import { revalidatePath } from "next/cache";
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
});

export async function saveBankAccountAction(input: {
  id?: string;
  branchId: string;
  name: string;
  bankName: string;
  accountLastFour: string;
  currencyCode: string;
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
      const current = await prisma.bankAccount.findFirst({
        where: { id: parsed.data.id, organizationId: user.organizationId },
        select: { id: true, branchId: true },
      });
      if (!current || (!current.branchId && !user.scopeAllBranches) || (current.branchId && !user.scopeAllBranches && !user.branchIds.includes(current.branchId))) {
        return { error: "Bank account is outside your branch access." };
      }
      await prisma.bankAccount.update({
        where: { id: current.id },
        data: {
          branchId,
          name: parsed.data.name,
          bankName: parsed.data.bankName || null,
          accountLastFour: parsed.data.accountLastFour || null,
          currencyCode: parsed.data.currencyCode,
        },
      });
    } else {
      await prisma.bankAccount.create({
        data: {
          organizationId: user.organizationId,
          branchId,
          name: parsed.data.name,
          bankName: parsed.data.bankName || null,
          accountLastFour: parsed.data.accountLastFour || null,
          currencyCode: parsed.data.currencyCode,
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
  return { success: parsed.data.isActive ? "Bank account activated." : "Bank account deactivated." };
}
