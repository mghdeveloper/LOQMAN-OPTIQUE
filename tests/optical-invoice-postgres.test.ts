import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { AccountType, Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { addLineToOpticalInvoice, cancelUnpaidOpticalInvoice, createOpticalOrderInvoice, priceOpticalInvoiceLines } from "../lib/optical-invoice";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const isNamedTestDatabase = Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.toLowerCase().includes("test"));

async function cleanupTestOrganization(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.opticalOrder.deleteMany({ where: { organizationId } });
  await tx.sale.deleteMany({ where: { organizationId } });
  await tx.cashMovement.deleteMany({ where: { session: { organizationId } } });
  await tx.cashSession.deleteMany({ where: { organizationId } });
  const journals = await tx.journalEntry.findMany({ where: { organizationId }, select: { id: true } });
  await tx.journalLine.deleteMany({ where: { entryId: { in: journals.map((entry) => entry.id) } } });
  await tx.journalEntry.deleteMany({ where: { organizationId } });
  await tx.fiscalPeriod.deleteMany({ where: { organizationId } });
  await tx.account.deleteMany({ where: { organizationId } });
  await tx.customerTimelineEvent.deleteMany({ where: { organizationId } });
  await tx.auditLog.deleteMany({ where: { organizationId } });
  await tx.customer.deleteMany({ where: { organizationId } });
  await tx.user.deleteMany({ where: { organizationId } });
  await tx.bankAccount.deleteMany({ where: { organizationId } });
  await tx.branch.deleteMany({ where: { organizationId } });
  await tx.legalEntity.deleteMany({ where: { organizationId } });
  await tx.organization.deleteMany({ where: { id: organizationId } });
}

test("PostgreSQL optical invoice creation links the order, deposit, receivable and journal", {
  skip: !isNamedTestDatabase,
}, async () => {
  if (!testDatabaseUrl) return;
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabaseUrl }) });
  const suffix = randomUUID();
  const ids = {
    organization: randomUUID(),
    entity: randomUUID(),
    branch: randomUUID(),
    user: randomUUID(),
    customer: randomUUID(),
    session: randomUUID(),
    order: randomUUID(),
  };
  let connected = false;
  try {
    await prisma.$connect();
    connected = true;
    const staleOrganizations = await prisma.organization.findMany({
      where: { name: { startsWith: "Optical invoice test " }, code: { startsWith: "OI-" } },
      select: { id: true },
    });
    for (const stale of staleOrganizations) {
      await prisma.$transaction((tx) => cleanupTestOrganization(tx, stale.id), { timeout: 15000 });
    }
    await prisma.organization.create({
      data: { id: ids.organization, name: `Optical invoice test ${suffix}`, code: `OI-${suffix}` },
    });
    await prisma.legalEntity.create({
      data: { id: ids.entity, organizationId: ids.organization, name: `Optical invoice test ${suffix}` },
    });
    await prisma.branch.create({
      data: {
        id: ids.branch,
        organizationId: ids.organization,
        entityId: ids.entity,
        code: `OI-${suffix}`,
        name: "Optical invoice test",
        city: "Test",
      },
    });
    await prisma.user.create({
      data: {
        id: ids.user,
        organizationId: ids.organization,
        email: `${suffix}@example.invalid`,
        passwordHash: "test-only",
        fullName: "Optical invoice test",
      },
    });
    await prisma.customer.create({
      data: {
        id: ids.customer,
        organizationId: ids.organization,
        customerNumber: `OI-${suffix}`,
        fullName: "Optical invoice customer",
        phone: "0000000000",
        registeredBranchId: ids.branch,
      },
    });
    await prisma.cashSession.create({
      data: {
        id: ids.session,
        organizationId: ids.organization,
        branchId: ids.branch,
        openedById: ids.user,
        openingBalance: new Prisma.Decimal("0.00"),
      },
    });
    const now = new Date();
    await prisma.fiscalPeriod.create({
      data: {
        organizationId: ids.organization,
        name: `Optical test period ${suffix}`,
        startsAt: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)),
        endsAt: new Date(Date.UTC(now.getUTCFullYear(), 11, 31, 23, 59, 59)),
      },
    });
    await prisma.account.createMany({
      data: [
        { organizationId: ids.organization, code: "1000", name: "Cash", type: AccountType.ASSET },
        { organizationId: ids.organization, code: "1100", name: "Receivables", type: AccountType.ASSET },
        { organizationId: ids.organization, code: "2100", name: "Tax payable", type: AccountType.LIABILITY },
        { organizationId: ids.organization, code: "4000", name: "Sales", type: AccountType.INCOME },
      ],
    });

    const invoice = priceOpticalInvoiceLines([{
      productId: null,
      variantId: null,
      description: "Custom lens service",
      sku: null,
      quantity: 1,
      unitPrice: new Prisma.Decimal("100.00"),
      taxRate: new Prisma.Decimal("20"),
      unitCostSnapshot: new Prisma.Decimal("0"),
    }]);
    const result = await prisma.$transaction(async (tx) => {
      const sale = await createOpticalOrderInvoice(tx, {
        organizationId: ids.organization,
        branchId: ids.branch,
        customerId: ids.customer,
        salesEmployeeId: null,
        createdById: ids.user,
        currencyCode: "MAD",
        orderNumber: `ORD-${suffix}`,
        items: invoice.items,
        subtotal: invoice.subtotal,
        tax: invoice.tax,
        total: invoice.total,
        deposit: new Prisma.Decimal("5.00"),
        depositMethod: "CASH",
        depositBankAccountId: null,
      });
      const adjustment = await addLineToOpticalInvoice(tx, {
        saleId: sale.id,
        organizationId: ids.organization,
        branchId: ids.branch,
        actorId: ids.user,
        quantity: 1,
        unitPrice: new Prisma.Decimal("10.00"),
        taxRate: new Prisma.Decimal("20"),
      });
      await tx.saleItem.create({
        data: {
          saleId: sale.id,
          productId: null,
          descriptionSnapshot: "Additional optical fitting",
          quantity: 1,
          unitPrice: new Prisma.Decimal("10.00"),
          taxAmount: adjustment.tax,
        },
      });
      const cancellationInvoice = await createOpticalOrderInvoice(tx, {
        organizationId: ids.organization,
        branchId: ids.branch,
        customerId: ids.customer,
        salesEmployeeId: null,
        createdById: ids.user,
        currencyCode: "MAD",
        orderNumber: `ORD-CANCEL-${suffix}`,
        items: priceOpticalInvoiceLines([{
          productId: null,
          variantId: null,
          description: "Unpaid custom service",
          sku: null,
          quantity: 1,
          unitPrice: new Prisma.Decimal("10.00"),
          taxRate: new Prisma.Decimal("0"),
          unitCostSnapshot: new Prisma.Decimal("0"),
        }]).items,
        subtotal: new Prisma.Decimal("10.00"),
        tax: new Prisma.Decimal("0.00"),
        total: new Prisma.Decimal("10.00"),
        deposit: new Prisma.Decimal("0.00"),
        depositMethod: "CASH",
        depositBankAccountId: null,
      });
      await cancelUnpaidOpticalInvoice(tx, {
        saleId: cancellationInvoice.id,
        organizationId: ids.organization,
        branchId: ids.branch,
        actorId: ids.user,
        reason: "Customer cancelled before production",
      });
      const order = await tx.opticalOrder.create({
        data: {
          id: ids.order,
          organizationId: ids.organization,
          branchId: ids.branch,
          customerId: ids.customer,
          createdById: ids.user,
          number: `ORD-${suffix}`,
          total: invoice.total.plus(adjustment.total),
          deposit: new Prisma.Decimal("5.00"),
          paidAmount: new Prisma.Decimal("5.00"),
          saleId: sale.id,
        },
        include: { sale: { include: { payments: true, items: true } } },
      });
      const journals = await tx.journalEntry.findMany({
        where: { sourceId: sale.id },
        include: { lines: true },
      });
      const cancelledSale = await tx.sale.findUniqueOrThrow({ where: { id: cancellationInvoice.id } });
      const cancellationJournal = await tx.journalEntry.findFirst({
        where: { sourceId: cancellationInvoice.id, sourceType: "SALE_CANCELLATION" },
        include: { lines: true },
      });
      const cashMovement = await tx.cashMovement.findFirst({ where: { sessionId: ids.session, reference: { startsWith: "PAY-" } } });
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: ids.customer } });
      const updatedSale = await tx.sale.findUniqueOrThrow({ where: { id: sale.id } });
      return { updatedSale, linkedSale: order.sale, order, journals, cancelledSale, cancellationJournal, cashMovement, customer };
    });

    assert.equal(result.linkedSale?.id, result.updatedSale.id);
    assert.equal(result.updatedSale.total.toFixed(2), "132.00");
    assert.equal(result.order.total.toFixed(2), "132.00");
    assert.equal(result.updatedSale.balanceAmount.toFixed(2), "127.00");
    assert.equal(result.updatedSale.status, "PARTIALLY_PAID");
    assert.equal(result.linkedSale?.payments.length, 1);
    assert.equal(result.linkedSale?.items.length, 2);
    assert.equal(result.linkedSale?.items[0].descriptionSnapshot, "Custom lens service");
    assert.equal(result.customer.balance.toFixed(2), "127.00");
    assert.equal(result.cashMovement?.amount.toFixed(2), "5.00");
    assert.equal(result.cancelledSale.status, "CANCELLED");
    assert.equal(result.cancelledSale.balanceAmount.toFixed(2), "0.00");
    assert.equal(result.journals.length, 2);
    assert.ok(result.cancellationJournal);
    for (const journal of [...result.journals, result.cancellationJournal!]) {
      assert.equal(
        journal.lines.reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0)).toFixed(2),
        journal.lines.reduce((sum, line) => sum.plus(line.credit), new Prisma.Decimal(0)).toFixed(2),
      );
    }
  } finally {
    if (connected) {
      try {
        await prisma.$transaction(async (tx) => {
          await cleanupTestOrganization(tx, ids.organization);
        }, { timeout: 15000 });
      } finally {
        await prisma.$disconnect();
      }
    }
  }
});
