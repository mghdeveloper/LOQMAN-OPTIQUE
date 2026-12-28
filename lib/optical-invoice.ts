import { randomBytes, randomUUID } from "node:crypto";
import { CashMovementType, JournalEntryStatus, Prisma } from "@prisma/client";

export type OpticalInvoiceLineInput = {
  productId: string | null;
  variantId: string | null;
  description: string;
  sku: string | null;
  quantity: number;
  unitPrice: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  unitCostSnapshot: Prisma.Decimal;
  isCustomPending?: boolean;
  pendingSupplierId?: string | null;
  pendingCategory?: string | null;
  pricingSnapshot?: Prisma.InputJsonValue;
};

export function priceOpticalInvoiceLines(lines: OpticalInvoiceLineInput[]) {
  const items = lines.map((line) => {
    const lineSubtotal = line.unitPrice.mul(line.quantity);
    const taxAmount = lineSubtotal.mul(line.taxRate).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    return {
      ...line,
      taxAmount,
      costSnapshot: line.unitCostSnapshot.mul(line.quantity).toDecimalPlaces(2),
    };
  });
  const subtotal = items.reduce((sum, item) => sum.plus(item.unitPrice.mul(item.quantity)), new Prisma.Decimal(0)).toDecimalPlaces(2);
  const tax = items.reduce((sum, item) => sum.plus(item.taxAmount), new Prisma.Decimal(0)).toDecimalPlaces(2);
  return { items, subtotal, tax, total: subtotal.plus(tax).toDecimalPlaces(2) };
}

export async function createOpticalOrderInvoice(tx: Prisma.TransactionClient, input: {
  organizationId: string;
  branchId: string;
  customerId: string;
  salesEmployeeId: string | null;
  createdById: string;
  currencyCode: string;
  orderNumber: string;
  items: ReturnType<typeof priceOpticalInvoiceLines>["items"];
  subtotal: Prisma.Decimal;
  tax: Prisma.Decimal;
  total: Prisma.Decimal;
  deposit: Prisma.Decimal;
  depositMethod: string;
  depositBankAccountId: string | null;
}) {
  if (input.deposit.greaterThan(input.total)) throw new Error("Deposit cannot exceed the order total.");
  if (input.deposit.isZero() && input.depositBankAccountId) throw new Error("Choose a bank account only when recording a deposit.");
  if (input.depositMethod === "CASH" && input.depositBankAccountId) throw new Error("Choose a bank account only for non-cash deposits.");
  if (input.depositMethod === "BANK_TRANSFER" && input.deposit.greaterThan(0) && !input.depositBankAccountId) {
    throw new Error("Select the bank account receiving the transfer.");
  }

  const saleNumber = `SAL-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const balanceAmount = input.total.minus(input.deposit).toDecimalPlaces(2);
  const status = balanceAmount.isZero() ? "COMPLETED" : input.deposit.isZero() ? "UNPAID" : "PARTIALLY_PAID";
  const sale = await tx.sale.create({
    data: {
      organizationId: input.organizationId,
      branchId: input.branchId,
      salesEmployeeId: input.salesEmployeeId,
      customerId: input.customerId,
      number: saleNumber,
      idempotencyKey: randomUUID(),
      subtotal: input.subtotal,
      tax: input.tax,
      total: input.total,
      paidAmount: input.deposit,
      balanceAmount,
      costAmount: new Prisma.Decimal(0),
      currencyCode: input.currencyCode,
      exchangeRate: new Prisma.Decimal(1),
      status,
      items: {
        create: input.items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          descriptionSnapshot: item.description,
          skuSnapshot: item.sku,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxAmount: item.taxAmount,
          originalUnitPrice: item.unitPrice,
          discountAmount: new Prisma.Decimal(0),
          unitCostSnapshot: item.unitCostSnapshot,
          costSnapshot: item.costSnapshot,
          isCustomPending: item.isCustomPending ?? false,
          pendingSupplierId: item.pendingSupplierId ?? null,
          pendingCategory: item.pendingCategory ?? null,
          pricingSnapshot: item.pricingSnapshot,
        })),
      },
    },
  });

  if (input.deposit.greaterThan(0)) {
    const paymentReference = `PAY-${sale.number}-1`;
    const bankAccount = input.depositBankAccountId
      ? await tx.bankAccount.findFirst({
          where: {
            id: input.depositBankAccountId,
            organizationId: input.organizationId,
            isActive: true,
            currencyCode: input.currencyCode,
            OR: [{ branchId: null }, { branchId: input.branchId }],
          },
          select: { id: true },
        })
      : null;
    if (input.depositBankAccountId && !bankAccount) throw new Error("Select an active bank account for this branch and invoice currency.");

    const payment = await tx.salePayment.create({
      data: {
        saleId: sale.id,
        method: input.depositMethod,
        amount: input.deposit,
        reference: paymentReference,
        recordedById: input.createdById,
        bankAccountId: bankAccount?.id ?? null,
      },
    });
    await tx.customerTimelineEvent.create({
      data: {
        organizationId: input.organizationId,
        customerId: input.customerId,
        branchId: input.branchId,
        actorId: input.createdById,
        type: "PAYMENT",
        title: `Optical order deposit · ${sale.number}`,
        description: `${input.deposit.toFixed(2)} ${input.currencyCode} received by ${input.depositMethod}.`,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorId: input.createdById,
        action: "sale.payment_recorded",
        entity: "SalePayment",
        entityId: payment.id,
        branchId: input.branchId,
        metadata: { saleId: sale.id, opticalOrderNumber: input.orderNumber, amount: input.deposit.toFixed(2), method: input.depositMethod },
      },
    });
    if (input.depositMethod === "CASH") {
      const session = await tx.cashSession.findFirst({
        where: { organizationId: input.organizationId, branchId: input.branchId, status: "OPEN" },
        orderBy: { openedAt: "desc" },
        select: { id: true },
      });
      if (!session) throw new Error("Open this branch's cash register before recording a cash deposit.");
      await tx.cashMovement.create({
        data: {
          sessionId: session.id,
          actorId: input.createdById,
          type: CashMovementType.INCOME,
          amount: input.deposit,
          reference: paymentReference,
          description: `Optical order deposit ${input.orderNumber}`,
        },
      });
    }
    if (bankAccount) {
      await tx.bankTransaction.create({
        data: {
          organizationId: input.organizationId,
          branchId: input.branchId,
          bankAccountId: bankAccount.id,
          actorId: input.createdById,
          salePaymentId: payment.id,
          type: "POS_SALE_PAYMENT",
          amount: input.deposit,
          reference: paymentReference,
          description: `Optical order deposit ${input.orderNumber}`,
        },
      });
    }
  }

  if (balanceAmount.greaterThan(0)) {
    const updatedCustomer = await tx.customer.updateMany({
      where: { id: input.customerId, organizationId: input.organizationId },
      data: { balance: { increment: balanceAmount } },
    });
    if (updatedCustomer.count !== 1) throw new Error("The optical order customer could not be updated.");
  }

  const now = new Date();
  const period = await tx.fiscalPeriod.findFirst({
    where: { organizationId: input.organizationId, status: "OPEN", startsAt: { lte: now }, endsAt: { gte: now } },
    select: { id: true },
  });
  if (!period) throw new Error("An open fiscal period is required to issue the optical order invoice.");
  const accountCodes = [
    ...(input.deposit.greaterThan(0) ? [input.depositMethod === "CASH" ? "1000" : "1010"] : []),
    ...(balanceAmount.greaterThan(0) ? ["1100"] : []),
    ...(input.subtotal.greaterThan(0) ? ["4000"] : []),
    ...(input.tax.greaterThan(0) ? ["2100"] : []),
  ];
  const accounts = await tx.account.findMany({
    where: { organizationId: input.organizationId, code: { in: accountCodes }, isActive: true },
    select: { id: true, code: true },
  });
  const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
  if (accountCodes.some((code) => !accountByCode.has(code))) {
    throw new Error("Configure the invoice, customer receivable, cash/bank and tax accounts before issuing an optical order invoice.");
  }
  const journalLines: { accountId: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[] = [];
  if (input.deposit.greaterThan(0)) {
    journalLines.push({
      accountId: accountByCode.get(input.depositMethod === "CASH" ? "1000" : "1010")!,
      debit: input.deposit,
      credit: new Prisma.Decimal(0),
    });
  }
  if (balanceAmount.greaterThan(0)) {
    journalLines.push({ accountId: accountByCode.get("1100")!, debit: balanceAmount, credit: new Prisma.Decimal(0) });
  }
  if (input.subtotal.greaterThan(0)) {
    journalLines.push({ accountId: accountByCode.get("4000")!, debit: new Prisma.Decimal(0), credit: input.subtotal });
  }
  if (input.tax.greaterThan(0)) {
    journalLines.push({ accountId: accountByCode.get("2100")!, debit: new Prisma.Decimal(0), credit: input.tax });
  }
  await tx.journalEntry.create({
    data: {
      organizationId: input.organizationId,
      branchId: input.branchId,
      periodId: period.id,
      createdById: input.createdById,
      postedById: input.createdById,
      number: `JE-${sale.number}`,
      entryDate: now,
      description: `Optical order invoice ${sale.number} · ${input.orderNumber}`,
      status: JournalEntryStatus.POSTED,
      sourceType: "SALE",
      sourceId: sale.id,
      postedAt: now,
      lines: { create: journalLines.map((line) => ({ accountId: line.accountId, debit: line.debit, credit: line.credit })) },
    },
  });
  return sale;
}

export async function addLineToOpticalInvoice(tx: Prisma.TransactionClient, input: {
  saleId: string | null;
  organizationId: string;
  branchId: string;
  actorId: string;
  quantity: number;
  unitPrice: Prisma.Decimal;
  taxRate: Prisma.Decimal;
}) {
  if (!input.saleId) throw new Error("An active invoice is required before changing this optical order.");
  const sale = await tx.sale.findFirst({
    where: { id: input.saleId, organizationId: input.organizationId, branchId: input.branchId },
    select: { id: true, number: true, customerId: true, paidAmount: true, currencyCode: true, status: true },
  });
  if (!sale || ["CANCELLED", "VOID", "REFUNDED", "PARTIALLY_REFUNDED"].includes(sale.status)) {
    throw new Error("An active invoice is required before changing this optical order.");
  }

  const subtotal = input.unitPrice.mul(input.quantity).toDecimalPlaces(2);
  const tax = subtotal.mul(input.taxRate).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const total = subtotal.plus(tax).toDecimalPlaces(2);
  const updatedSale = await tx.sale.updateMany({
    where: { id: sale.id, organizationId: input.organizationId },
    data: {
      subtotal: { increment: subtotal },
      tax: { increment: tax },
      total: { increment: total },
      balanceAmount: { increment: total },
      ...(["COMPLETED", "UNPAID"].includes(sale.status)
        ? { status: sale.paidAmount.greaterThan(0) ? "PARTIALLY_PAID" : "UNPAID" }
        : {}),
    },
  });
  if (updatedSale.count !== 1) throw new Error("Optical order invoice changed before the line could be added.");
  if (sale.customerId) {
    const updatedCustomer = await tx.customer.updateMany({
      where: { id: sale.customerId, organizationId: input.organizationId },
      data: { balance: { increment: total } },
    });
    if (updatedCustomer.count !== 1) throw new Error("Optical invoice customer receivable could not be updated.");
  }

  const now = new Date();
  const period = await tx.fiscalPeriod.findFirst({
    where: { organizationId: input.organizationId, status: "OPEN", startsAt: { lte: now }, endsAt: { gte: now } },
    select: { id: true },
  });
  if (!period) throw new Error("An open fiscal period is required to post the optical invoice adjustment.");
  const accountCodes = ["1100", "4000", ...(tax.greaterThan(0) ? ["2100"] : [])];
  const accounts = await tx.account.findMany({
    where: { organizationId: input.organizationId, code: { in: accountCodes }, isActive: true },
    select: { id: true, code: true },
  });
  const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
  if (accountCodes.some((code) => !accountByCode.has(code))) {
    throw new Error("Configure receivable, sales and tax accounts before adjusting an optical invoice.");
  }
  const lines: Prisma.JournalLineCreateWithoutEntryInput[] = [
    { account: { connect: { id: accountByCode.get("1100")! } }, debit: total },
    { account: { connect: { id: accountByCode.get("4000")! } }, credit: subtotal },
    ...(tax.greaterThan(0) ? [{ account: { connect: { id: accountByCode.get("2100")! } }, credit: tax }] : []),
  ];
  await tx.journalEntry.create({
    data: {
      organizationId: input.organizationId,
      branchId: input.branchId,
      periodId: period.id,
      createdById: input.actorId,
      postedById: input.actorId,
      number: `JE-ADJ-${randomUUID()}`,
      entryDate: now,
      description: `Optical invoice adjustment · ${sale.number}`,
      status: JournalEntryStatus.POSTED,
      sourceType: "SALE_ADJUSTMENT",
      sourceId: sale.id,
      postedAt: now,
      lines: { create: lines },
    },
  });
  return { saleId: sale.id, saleNumber: sale.number, customerId: sale.customerId, currencyCode: sale.currencyCode, subtotal, tax, total };
}

export async function cancelUnpaidOpticalInvoice(tx: Prisma.TransactionClient, input: {
  saleId: string | null;
  organizationId: string;
  branchId: string;
  actorId: string;
  reason: string;
}) {
  if (!input.saleId) return;
  const sale = await tx.sale.findFirst({
    where: { id: input.saleId, organizationId: input.organizationId, branchId: input.branchId },
    select: { id: true, number: true, customerId: true, subtotal: true, tax: true, total: true, paidAmount: true, balanceAmount: true, status: true },
  });
  if (!sale) throw new Error("The optical order invoice was not found in your branch scope.");
  if (sale.status === "CANCELLED") return;
  if (!sale.paidAmount.isZero()) {
    throw new Error("Reverse or refund every invoice payment before cancelling the optical order.");
  }
  if (!sale.balanceAmount.equals(sale.subtotal.plus(sale.tax))) {
    throw new Error("Optical invoice totals are inconsistent; cancellation requires an accounting review.");
  }

  const now = new Date();
  const period = await tx.fiscalPeriod.findFirst({
    where: { organizationId: input.organizationId, status: "OPEN", startsAt: { lte: now }, endsAt: { gte: now } },
    select: { id: true },
  });
  if (!period && sale.balanceAmount.greaterThan(0)) throw new Error("An open fiscal period is required to cancel the optical invoice.");
  const accountCodes = [
    ...(sale.balanceAmount.greaterThan(0) ? ["1100"] : []),
    ...(sale.subtotal.greaterThan(0) ? ["4000"] : []),
    ...(sale.tax.greaterThan(0) ? ["2100"] : []),
  ];
  const accounts = await tx.account.findMany({
    where: { organizationId: input.organizationId, code: { in: accountCodes }, isActive: true },
    select: { id: true, code: true },
  });
  const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
  if (accountCodes.some((code) => !accountByCode.has(code))) {
    throw new Error("Configure receivable, sales and tax accounts before cancelling the optical invoice.");
  }

  if (sale.customerId && sale.balanceAmount.greaterThan(0)) {
    const updatedCustomer = await tx.customer.updateMany({
      where: { id: sale.customerId, organizationId: input.organizationId, balance: { gte: sale.balanceAmount } },
      data: { balance: { decrement: sale.balanceAmount } },
    });
    if (updatedCustomer.count !== 1) throw new Error("Customer receivable balance is inconsistent; optical invoice cancellation was stopped.");
  }
  const updatedSale = await tx.sale.updateMany({
    where: { id: sale.id, paidAmount: new Prisma.Decimal(0), balanceAmount: sale.balanceAmount, status: { not: "CANCELLED" } },
    data: { status: "CANCELLED", balanceAmount: new Prisma.Decimal(0) },
  });
  if (updatedSale.count !== 1) throw new Error("Optical invoice changed concurrently. Refresh and retry cancellation.");
  if (sale.balanceAmount.greaterThan(0)) {
    await tx.journalEntry.create({
      data: {
        organizationId: input.organizationId,
        branchId: input.branchId,
        periodId: period!.id,
        createdById: input.actorId,
        postedById: input.actorId,
        number: `JE-CANCEL-${sale.number}`,
        entryDate: now,
        description: `Cancelled optical invoice ${sale.number}: ${input.reason}`,
        status: JournalEntryStatus.POSTED,
        sourceType: "SALE_CANCELLATION",
        sourceId: sale.id,
        postedAt: now,
        lines: {
          create: [
            ...(sale.subtotal.greaterThan(0) ? [{ accountId: accountByCode.get("4000")!, debit: sale.subtotal }] : []),
            ...(sale.tax.greaterThan(0) ? [{ accountId: accountByCode.get("2100")!, debit: sale.tax }] : []),
            { accountId: accountByCode.get("1100")!, credit: sale.balanceAmount },
          ],
        },
      },
    });
  }
  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: "sale.cancelled",
      entity: "Sale",
      entityId: sale.id,
      branchId: input.branchId,
      metadata: { opticalOrderCancellation: true, reason: input.reason },
    },
  });
}
