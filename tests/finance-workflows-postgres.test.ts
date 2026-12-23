import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Prisma, RecurringExpenseInterval } from "@prisma/client";
import { findAccessibleActiveFinanceBranch } from "../lib/finance-access";
import { generateDueRecurringExpenseDrafts } from "../lib/recurring-expense-service";
import { getPrisma } from "../lib/prisma";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const isNamedTestDatabase = Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.toLowerCase().includes("test"));

test("PostgreSQL protects finance branch scope, payment idempotency, imports and recurring reminders", {
  skip: !isNamedTestDatabase,
}, async () => {
  if (!testDatabaseUrl) return;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = testDatabaseUrl;
  const prisma = getPrisma();
  const suffix = randomUUID();
  const ids = {
    organization: randomUUID(),
    entity: randomUUID(),
    branch: randomUUID(),
    otherBranch: randomUUID(),
    user: randomUUID(),
    bankAccount: randomUUID(),
    supplier: randomUUID(),
    cashSession: randomUUID(),
    financeEntry: randomUUID(),
    recurringExpense: randomUUID(),
  };
  let connected = false;
  try {
    await prisma.$connect();
    connected = true;
    await prisma.organization.create({ data: { id: ids.organization, name: `Finance test ${suffix}`, code: `FT-${suffix}` } });
    await prisma.legalEntity.create({ data: { id: ids.entity, organizationId: ids.organization, name: `Finance test ${suffix}` } });
    await prisma.branch.createMany({
      data: [
        { id: ids.branch, organizationId: ids.organization, entityId: ids.entity, code: `FT-${suffix}`, name: "Finance test", city: "Test" },
        { id: ids.otherBranch, organizationId: ids.organization, entityId: ids.entity, code: `FO-${suffix}`, name: "Other test branch", city: "Test" },
      ],
    });
    await prisma.user.create({
      data: { id: ids.user, organizationId: ids.organization, email: `${suffix}@example.invalid`, passwordHash: "test-only", fullName: "Finance test" },
    });
    await prisma.bankAccount.create({
      data: { id: ids.bankAccount, organizationId: ids.organization, branchId: ids.branch, name: `Test bank ${suffix}` },
    });
    await prisma.supplier.create({
      data: { id: ids.supplier, organizationId: ids.organization, name: `Finance supplier ${suffix}`, balance: new Prisma.Decimal("100.00") },
    });
    await prisma.cashSession.create({
      data: {
        id: ids.cashSession,
        organizationId: ids.organization,
        branchId: ids.branch,
        openedById: ids.user,
        registerName: "Test register",
        openingBalance: new Prisma.Decimal("100.00"),
        movements: { create: { actorId: ids.user, type: "OPENING", amount: new Prisma.Decimal("100.00") } },
      },
    });
    await prisma.financeEntry.create({
      data: {
        id: ids.financeEntry,
        organizationId: ids.organization,
        branchId: ids.branch,
        recordedById: ids.user,
        type: "EXPENSE",
        category: "Test",
        description: "Concurrent payment test",
        amount: new Prisma.Decimal("80.00"),
        method: "CASH",
        status: "APPROVED",
        incurredAt: new Date(),
      },
    });

    assert.ok(await findAccessibleActiveFinanceBranch(prisma, {
      organizationId: ids.organization,
      branchId: ids.branch,
      scopeAllBranches: false,
      branchIds: [ids.branch],
    }));
    assert.equal(await findAccessibleActiveFinanceBranch(prisma, {
      organizationId: ids.organization,
      branchId: ids.otherBranch,
      scopeAllBranches: false,
      branchIds: [ids.branch],
    }), null);

    const settleApprovedEntry = () => prisma.$transaction(async (tx) => {
      const changed = await tx.financeEntry.updateMany({
        where: { id: ids.financeEntry, status: "APPROVED" },
        data: { status: "PAID", paidById: ids.user, paidAt: new Date() },
      });
      if (changed.count !== 1) throw new Error("Finance entry was already settled.");
      await tx.cashMovement.create({
        data: {
          sessionId: ids.cashSession,
          actorId: ids.user,
          financeEntryId: ids.financeEntry,
          type: "EXPENSE",
          amount: new Prisma.Decimal("80.00"),
        },
      });
    }, { isolationLevel: "Serializable" });
    const settlementAttempts = await Promise.allSettled([settleApprovedEntry(), settleApprovedEntry()]);
    assert.equal(settlementAttempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    assert.equal(await prisma.cashMovement.count({ where: { financeEntryId: ids.financeEntry } }), 1);

    const paySupplierByBank = () => prisma.$transaction(async (tx) => {
      const changed = await tx.supplier.updateMany({
        where: { id: ids.supplier, organizationId: ids.organization, balance: { gte: new Prisma.Decimal("80.00") } },
        data: { balance: { decrement: new Prisma.Decimal("80.00") } },
      });
      if (changed.count !== 1) throw new Error("Supplier balance changed during payment.");
      const payment = await tx.supplierPayment.create({
        data: {
          organizationId: ids.organization,
          supplierId: ids.supplier,
          amount: new Prisma.Decimal("80.00"),
          currencyCode: "MAD",
          exchangeRate: new Prisma.Decimal(1),
          baseCurrencyAmount: new Prisma.Decimal("80.00"),
          method: "BANK_TRANSFER",
          paidAt: new Date(),
          actorId: ids.user,
        },
      });
      await tx.bankTransaction.create({
        data: {
          organizationId: ids.organization,
          branchId: ids.branch,
          bankAccountId: ids.bankAccount,
          actorId: ids.user,
          supplierPaymentId: payment.id,
          type: "SUPPLIER_PAYMENT_OUT",
          amount: new Prisma.Decimal("-80.00"),
          description: "Test supplier payment",
        },
      });
      return payment.id;
    }, { isolationLevel: "Serializable" });
    const supplierAttempts = await Promise.allSettled([paySupplierByBank(), paySupplierByBank()]);
    assert.equal(supplierAttempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    const cashPayment = await prisma.supplierPayment.create({
      data: {
        organizationId: ids.organization,
        supplierId: ids.supplier,
        amount: new Prisma.Decimal("20.00"),
        currencyCode: "MAD",
        exchangeRate: new Prisma.Decimal(1),
        baseCurrencyAmount: new Prisma.Decimal("20.00"),
        method: "CASH",
        paidAt: new Date(),
        actorId: ids.user,
      },
    });
    await prisma.cashMovement.create({
      data: {
        sessionId: ids.cashSession,
        actorId: ids.user,
        supplierPaymentId: cashPayment.id,
        type: "EXPENSE",
        amount: new Prisma.Decimal("20.00"),
      },
    });
    assert.equal(await prisma.supplierPayment.count({ where: { supplierId: ids.supplier } }), 2);
    assert.equal(await prisma.bankTransaction.count({ where: { bankAccountId: ids.bankAccount, supplierPaymentId: { not: null } } }), 1);
    assert.equal(await prisma.cashMovement.count({ where: { supplierPaymentId: cashPayment.id } }), 1);

    const createImportBatch = () => prisma.bankStatementImportBatch.create({
      data: {
        organizationId: ids.organization,
        bankAccountId: ids.bankAccount,
        importedById: ids.user,
        fileName: "statement.csv",
        fileHash: "a".repeat(64),
        rowCount: 1,
        importedCount: 1,
      },
    });
    const importAttempts = await Promise.allSettled([createImportBatch(), createImportBatch()]);
    assert.equal(importAttempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    assert.equal(await prisma.bankStatementImportBatch.count({ where: { bankAccountId: ids.bankAccount } }), 1);

    const dueAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    dueAt.setUTCHours(0, 0, 0, 0);
    await prisma.recurringExpense.create({
      data: {
        id: ids.recurringExpense,
        organizationId: ids.organization,
        branchId: ids.branch,
        createdById: ids.user,
        title: "Test rent reminder",
        category: "RENT",
        description: "Automated recurring draft test",
        amount: new Prisma.Decimal("250.00"),
        method: "CASH",
        interval: RecurringExpenseInterval.MONTHLY,
        nextDueAt: dueAt,
      },
    });
    const recurringResults = await Promise.all([
      generateDueRecurringExpenseDrafts({ organizationId: ids.organization }),
      generateDueRecurringExpenseDrafts({ organizationId: ids.organization }),
    ]);
    assert.equal(recurringResults.reduce((total, result) => total + result.generated, 0), 1);
    assert.equal(await prisma.recurringExpenseOccurrence.count({ where: { scheduleId: ids.recurringExpense } }), 1);
    assert.equal(await prisma.userNotification.count({ where: { userId: ids.user, type: "RECURRING_EXPENSE_DRAFT" } }), 1);
    assert.equal(await prisma.financeEntry.count({ where: { organizationId: ids.organization, sourceType: "RECURRING_EXPENSE", status: { not: "PAID" } } }), 1);
  } finally {
    if (connected) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.userNotification.deleteMany({ where: { organizationId: ids.organization } });
          await tx.auditLog.deleteMany({ where: { organizationId: ids.organization } });
          await tx.bankTransaction.deleteMany({ where: { bankAccountId: ids.bankAccount } });
          await tx.cashMovement.deleteMany({ where: { sessionId: ids.cashSession } });
          await tx.supplierPayment.deleteMany({ where: { supplierId: ids.supplier } });
          const recurringOccurrences = await tx.recurringExpenseOccurrence.findMany({
            where: { scheduleId: ids.recurringExpense },
            select: { financeEntryId: true },
          });
          await tx.recurringExpenseOccurrence.deleteMany({ where: { scheduleId: ids.recurringExpense } });
          await tx.financeEntry.deleteMany({ where: { id: { in: [ids.financeEntry, ...recurringOccurrences.map((row) => row.financeEntryId)] } } });
          await tx.recurringExpense.deleteMany({ where: { id: ids.recurringExpense } });
          await tx.bankStatementImportBatch.deleteMany({ where: { bankAccountId: ids.bankAccount } });
          await tx.cashSession.deleteMany({ where: { id: ids.cashSession } });
          await tx.bankAccount.deleteMany({ where: { id: ids.bankAccount } });
          await tx.supplier.deleteMany({ where: { id: ids.supplier } });
          await tx.user.deleteMany({ where: { id: ids.user } });
          await tx.branch.deleteMany({ where: { id: { in: [ids.branch, ids.otherBranch] } } });
          await tx.legalEntity.deleteMany({ where: { id: ids.entity } });
          await tx.organization.deleteMany({ where: { id: ids.organization } });
        });
      } finally {
        await prisma.$disconnect();
      }
    }
    if (previousDatabaseUrl) process.env.DATABASE_URL = previousDatabaseUrl;
    else delete process.env.DATABASE_URL;
  }
});
