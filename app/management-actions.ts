"use server";

import { randomBytes } from "node:crypto";
import { AccountType, BranchOnboardingStatus, CashMovementType, CashSessionStatus, FinanceEntryType, FiscalPeriodStatus, JournalEntryStatus, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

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
        incurredAt: new Date(`${parsed.data.incurredAt}T00:00:00.000Z`),
      },
    });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: `finance.${parsed.data.type.toLowerCase()}_recorded`, entity: "FinanceEntry", entityId: created.id, branchId: branch.id, metadata: { amount: amount.toFixed(2), category: parsed.data.category, method: parsed.data.method } } });
    return created;
  });
  revalidatePath("/finance");
  revalidatePath("/reports");
  return { success: `${parsed.data.type === "INCOME" ? "Income" : "Expense"} of ${amount.toFixed(2)} recorded.`, entryId: entry.id };
}

export async function openCashSessionAction(input: { branchId: string; openingBalance: string; notes: string }) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({ branchId: z.uuid(), openingBalance: z.string().regex(/^\d+(?:\.\d{1,2})?$/), notes: z.string().trim().max(300) }).safeParse(input);
  if (!parsed.success) return { error: "Enter a valid opening balance and branch." };
  const openingBalance = new Prisma.Decimal(parsed.data.openingBalance);
  if (openingBalance.lessThan(0)) return { error: "Opening balance cannot be negative." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: branchScope(user, parsed.data.branchId), select: { id: true } });
  if (!branch) return { error: "Select a branch within your access." };
  try {
    const session = await prisma.$transaction(async (tx) => {
      const open = await tx.cashSession.findFirst({ where: { branchId: branch.id, status: CashSessionStatus.OPEN }, select: { id: true } });
      if (open) throw new Error("A cash drawer is already open for this branch.");
      const created = await tx.cashSession.create({
        data: {
          organizationId: user.organizationId, branchId: branch.id, openedById: user.id,
          openingBalance, notes: parsed.data.notes || null,
          movements: { create: { actorId: user.id, type: CashMovementType.OPENING, amount: openingBalance, description: parsed.data.notes || "Opening float" } },
        },
      });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "cash_session.opened", entity: "CashSession", entityId: created.id, branchId: branch.id, metadata: { openingBalance: openingBalance.toFixed(2) } } });
      return created;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/finance");
    return { success: "Cash drawer opened.", sessionId: session.id };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The cash drawer changed concurrently. Refresh and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A cash drawer is already open for this branch." };
    if (error instanceof Error && error.message.startsWith("A cash drawer")) return { error: error.message };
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
  const session = await prisma.cashSession.findFirst({
    where: { id: parsed.data.sessionId, organizationId: user.organizationId, status: CashSessionStatus.OPEN, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
    select: { id: true, branchId: true },
  });
  if (!session) return { error: "Open cash drawer not found in your branch scope." };
  await prisma.$transaction(async (tx) => {
    await tx.cashMovement.create({ data: { sessionId: session.id, actorId: user.id, type: parsed.data.type as CashMovementType, amount, description: parsed.data.description, reference: parsed.data.reference || null } });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "cash_movement.recorded", entity: "CashSession", entityId: session.id, branchId: session.branchId, metadata: { type: parsed.data.type, amount: amount.toFixed(2), reference: parsed.data.reference } } });
  });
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
    const difference = await prisma.$transaction(async (tx) => {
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
      const updated = await tx.cashSession.updateMany({
        where: { id: session.id, status: CashSessionStatus.OPEN },
        data: { status: CashSessionStatus.CLOSED, expectedBalance: expected, countedBalance: counted, difference: delta, closedAt: new Date(), closedById: user.id, notes: parsed.data.notes || session.notes },
      });
      if (updated.count !== 1) throw new Error("Cash drawer was closed concurrently. Refresh and retry.");
      await tx.cashMovement.create({ data: { sessionId: session.id, actorId: user.id, type: CashMovementType.CLOSING, amount: new Prisma.Decimal(0), description: `Expected ${expected.toFixed(2)}, counted ${counted.toFixed(2)}.` } });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "cash_session.closed", entity: "CashSession", entityId: session.id, branchId: session.branchId, metadata: { expected: expected.toFixed(2), counted: counted.toFixed(2), difference: delta.toFixed(2) } } });
      return delta;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/finance");
    return { success: `Cash drawer closed. Variance: ${difference.toFixed(2)}.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Cash drawer changed concurrently. Refresh and retry." };
    if (error instanceof Error && (error.message.startsWith("Open cash drawer") || error.message.startsWith("Cash drawer was closed"))) return { error: error.message };
    throw error;
  }
}

const defaultAccounts = [
  ["1000", "Cash on hand", "ASSET"], ["1010", "Bank accounts", "ASSET"], ["1100", "Customer receivables", "ASSET"],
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
    status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review employee details." };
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
