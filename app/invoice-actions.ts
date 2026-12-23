"use server";

import { CashMovementType, JournalEntryStatus, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getPrisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { currencyToMinorUnits, sumPositivePaymentMinorUnits } from "@/lib/invoice-payment";

const installmentSchema = z.object({
  saleId: z.uuid(),
  paymentDate: z.iso.date(),
  notes: z.string().trim().max(500),
  idempotencyKey: z.uuid(),
  payments: z.array(z.object({
    method: z.string().trim().min(1).max(40),
    amount: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),
    reference: z.string().trim().max(100),
    bankAccountId: z.union([z.uuid(), z.literal("")]).optional(),
  })).min(1).max(4),
});

export async function recordInvoicePaymentAction(input: {
  saleId: string;
  paymentDate: string;
  notes: string;
  idempotencyKey: string;
  payments: { method: string; amount: string; reference: string; bankAccountId?: string }[];
}) {
  const user = await requireUser();
  const parsed = installmentSchema.safeParse(input);
  if (!parsed.success) return { error: "Review the payment details." };
  const prisma = getPrisma();
  const hasInvoicePaymentPermission = user.roles.includes("Super Administrator")
    || user.permissions.has("collect_invoice_payments")
    || user.permissions.has("manage_payments");
  if (!hasInvoicePaymentPermission) {
    const isAccessibleOpticalOrder = (user.roles.includes("Super Administrator") || user.permissions.has("create_sales"))
      ? await prisma.opticalOrder.findFirst({
          where: {
            saleId: parsed.data.saleId,
            organizationId: user.organizationId,
            ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
          },
          select: { id: true },
        })
      : null;
    if (!isAccessibleOpticalOrder) return { error: "You do not have permission to collect invoice payments." };
  }
  const paidAt = new Date(`${parsed.data.paymentDate}T00:00:00.000Z`);
  if (paidAt > new Date()) return { error: "Payment date cannot be in the future." };
  let paymentTotalMinorUnits: bigint;
  try {
    paymentTotalMinorUnits = sumPositivePaymentMinorUnits(parsed.data.payments.map((payment) => payment.amount));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Review the payment details." };
  }
  const payments = parsed.data.payments.map((payment) => ({
    ...payment,
    amount: new Prisma.Decimal(payment.amount),
  }));
  const paymentTotal = new Prisma.Decimal(paymentTotalMinorUnits.toString()).dividedBy(100);
  const priorPayment = await prisma.salePayment.findUnique({
    where: { idempotencyKey: parsed.data.idempotencyKey },
    include: { sale: { select: { id: true, number: true, organizationId: true, branchId: true } } },
  });
  if (priorPayment) {
    const saleWithinScope = priorPayment.sale.organizationId === user.organizationId
      && (user.scopeAllBranches || user.branchIds.includes(priorPayment.sale.branchId));
    if (!saleWithinScope || priorPayment.saleId !== parsed.data.saleId) return { error: "This payment request is not available." };
    return { success: "Payment was already recorded." };
  }

  try {
    await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({
        where: {
          id: parsed.data.saleId,
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
        },
        include: {
          branch: { select: { operationalConfig: { select: { paymentMethods: true } } } },
        },
      });
      if (!sale) throw new Error("Invoice was not found in your branch access.");
      if (["CANCELLED", "VOID", "REFUNDED", "PARTIALLY_REFUNDED"].includes(sale.status)) throw new Error("Payments cannot be added to a cancelled or refunded invoice until its adjustment is reviewed.");
      if (paymentTotalMinorUnits > currencyToMinorUnits(sale.balanceAmount.toFixed(2))) throw new Error("Payment cannot exceed the current outstanding balance.");

      const configuredMethods = sale.branch.operationalConfig?.paymentMethods;
      if (Array.isArray(configuredMethods)) {
        const enabledMethods = new Set(configuredMethods.filter((method): method is string => typeof method === "string"));
        if (payments.some((payment) => !enabledMethods.has(payment.method))) throw new Error("A selected payment method is not enabled at this branch.");
      } else if (payments.some((payment) => !["CASH", "CARD", "BANK_TRANSFER", "DIGITAL", "OTHER"].includes(payment.method))) {
        throw new Error("Select a supported payment method.");
      }

      const period = await tx.fiscalPeriod.findFirst({
        where: { organizationId: user.organizationId, status: "OPEN", startsAt: { lte: paidAt }, endsAt: { gte: paidAt } },
        select: { id: true },
      });
      if (!period) throw new Error("An open fiscal period is required for the payment date.");

      const requiredAccountCodes = [...new Set(["1100", ...payments.map((payment) => payment.method === "CASH" ? "1000" : "1010")])];
      const accounts = await tx.account.findMany({
        where: { organizationId: user.organizationId, code: { in: requiredAccountCodes }, isActive: true },
        select: { id: true, code: true },
      });
      const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
      if (requiredAccountCodes.some((code) => !accountByCode.has(code))) {
        throw new Error("Configure the cash, bank and customer receivable accounts before recording payments.");
      }

      const cashPayments = payments.filter((payment) => payment.method === "CASH");
      for (const payment of payments) {
        if (payment.method === "CASH" && payment.bankAccountId) throw new Error("Choose a bank account only for bank or digital payments.");
        if (payment.method !== "CASH" && payment.bankAccountId) {
          const bank = await tx.bankAccount.findFirst({
            where: {
              id: payment.bankAccountId,
              organizationId: user.organizationId,
              isActive: true,
              currencyCode: sale.currencyCode,
              OR: [{ branchId: null }, { branchId: sale.branchId }],
            },
            select: { id: true },
          });
          if (!bank) throw new Error("Select an active bank account for this branch and invoice currency.");
        }
      }
      const cashSession = cashPayments.length ? await tx.cashSession.findFirst({
        where: { organizationId: user.organizationId, branchId: sale.branchId, status: "OPEN" },
        orderBy: { openedAt: "desc" },
        select: { id: true },
      }) : null;
      if (cashPayments.length && !cashSession) throw new Error("Open this branch's cash register before recording a cash payment.");

      const remainingBalance = sale.balanceAmount.minus(paymentTotal).toDecimalPlaces(2);
      const newPaidAmount = sale.paidAmount.plus(paymentTotal).toDecimalPlaces(2);
      const updated = await tx.sale.updateMany({
        where: { id: sale.id, organizationId: user.organizationId, balanceAmount: { gte: paymentTotal } },
        data: {
          paidAmount: newPaidAmount,
          balanceAmount: remainingBalance,
          ...(remainingBalance.isZero() && !["PARTIALLY_REFUNDED"].includes(sale.status) ? { status: "COMPLETED" } : {}),
        },
      });
      if (updated.count !== 1) throw new Error("Invoice balance changed while recording the payment. Refresh and retry.");
      await tx.opticalOrder.updateMany({
        where: { saleId: sale.id, organizationId: user.organizationId },
        data: { paidAmount: { increment: paymentTotal } },
      });

      const createdPayments = [];
      for (const [index, payment] of payments.entries()) {
        const record = await tx.salePayment.create({
          data: {
            saleId: sale.id,
            method: payment.method,
            amount: payment.amount,
            reference: payment.reference || null,
            notes: parsed.data.notes || null,
            paidAt,
            idempotencyKey: index === 0 ? parsed.data.idempotencyKey : null,
            recordedById: user.id,
            bankAccountId: payment.bankAccountId || null,
          },
        });
        createdPayments.push(record);
        if (payment.method !== "CASH" && payment.bankAccountId) {
          await tx.bankTransaction.create({
            data: {
              organizationId: user.organizationId,
              branchId: sale.branchId,
              bankAccountId: payment.bankAccountId,
              actorId: user.id,
              salePaymentId: record.id,
              type: "SALE_PAYMENT",
              amount: payment.amount,
              reference: payment.reference || sale.number,
              description: `Invoice payment ${sale.number}`,
              occurredAt: paidAt,
            },
          });
        }
        if (payment.method === "CASH" && cashSession) {
          await tx.cashMovement.create({
            data: {
              sessionId: cashSession.id,
              actorId: user.id,
              type: CashMovementType.INCOME,
              amount: payment.amount,
              reference: payment.reference || sale.number,
              description: `Invoice payment ${sale.number}`,
              createdAt: paidAt,
            },
          });
        }
        await tx.journalEntry.create({
          data: {
            organizationId: user.organizationId,
            branchId: sale.branchId,
            periodId: period.id,
            createdById: user.id,
            postedById: user.id,
            number: `JE-PAY-${record.id}`,
            entryDate: paidAt,
            description: `Invoice payment ${sale.number} · ${payment.method}`,
            status: JournalEntryStatus.POSTED,
            sourceType: "SALE_PAYMENT",
            sourceId: record.id,
            postedAt: new Date(),
            lines: {
              create: [
                { accountId: accountByCode.get(payment.method === "CASH" ? "1000" : "1010")!, debit: payment.amount },
                { accountId: accountByCode.get("1100")!, credit: payment.amount },
              ],
            },
          },
        });
      }

      if (sale.customerId) {
        const customerUpdate = await tx.customer.updateMany({
          where: { id: sale.customerId, organizationId: user.organizationId, balance: { gte: paymentTotal } },
          data: { balance: { decrement: paymentTotal } },
        });
        if (customerUpdate.count !== 1) throw new Error("Customer receivable balance is inconsistent. Contact an administrator.");
        await tx.customerTimelineEvent.create({
          data: {
            organizationId: user.organizationId,
            customerId: sale.customerId,
            branchId: sale.branchId,
            actorId: user.id,
            type: "PAYMENT",
            title: `Payment received · ${sale.number}`,
            description: `${paymentTotal.toFixed(2)} ${sale.currencyCode} received. Remaining invoice balance: ${remainingBalance.toFixed(2)} ${sale.currencyCode}.`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "sale.payment_recorded",
          entity: "Sale",
          entityId: sale.id,
          branchId: sale.branchId,
          metadata: {
            amount: paymentTotal.toFixed(2),
            paymentIds: createdPayments.map((payment) => payment.id),
            methods: payments.map((payment) => payment.method),
            remainingBalance: remainingBalance.toFixed(2),
          },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    revalidatePath("/invoices");
    revalidatePath(`/invoices/${parsed.data.saleId}`);
    revalidatePath("/pos");
    revalidatePath("/customers");
    revalidatePath("/finance");
    revalidatePath("/accounting");
    return { success: "Payment recorded successfully." };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { error: "The invoice changed concurrently. Refresh and retry the payment." };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const prior = await prisma.salePayment.findUnique({
        where: { idempotencyKey: parsed.data.idempotencyKey },
        include: { sale: { select: { number: true, organizationId: true, branchId: true } } },
      });
      if (prior && prior.sale.organizationId === user.organizationId
        && (user.scopeAllBranches || user.branchIds.includes(prior.sale.branchId))) {
        return { success: "Payment was already recorded." };
      }
      return { error: "A payment with this reference already exists on the invoice." };
    }
    if (error instanceof Error && [
      "Invoice was not found",
      "Payments cannot",
      "Payment cannot",
      "A selected payment",
      "Select a supported",
      "An open fiscal",
      "Configure the cash",
      "Choose a bank account",
      "Select an active bank",
      "Open this branch",
      "Invoice balance changed",
      "Customer receivable balance",
      "Enter a valid payment amount",
    ].some((prefix) => error.message.startsWith(prefix))) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function updateInvoiceDueDateAction(input: { saleId: string; dueAt: string }) {
      const user = await requireUser();
      if (!user.roles.includes("Super Administrator")
        && !user.permissions.has("collect_invoice_payments")
        && !user.permissions.has("manage_payments")) {
        return { error: "You do not have permission to update invoice due dates." };
      }
      const parsed = z.object({ saleId: z.uuid(), dueAt: z.union([z.iso.date(), z.literal("")]) }).safeParse(input);
      if (!parsed.success) return { error: "Choose a valid invoice due date." };
      const prisma = getPrisma();
      const sale = await prisma.sale.findFirst({
        where: {
          id: parsed.data.saleId,
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
          balanceAmount: { gt: 0 },
          status: { notIn: ["CANCELLED", "VOID", "REFUNDED"] },
        },
        select: { id: true, branchId: true },
      });
      if (!sale) return { error: "An outstanding, active invoice in your branch scope is required." };
      const dueAt = parsed.data.dueAt ? new Date(`${parsed.data.dueAt}T00:00:00.000Z`) : null;
      await prisma.$transaction(async (tx) => {
        await tx.sale.update({ where: { id: sale.id }, data: { dueAt } });
        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "sale.due_date_updated",
            entity: "Sale",
            entityId: sale.id,
            branchId: sale.branchId,
            metadata: { dueAt: dueAt?.toISOString() ?? null },
          },
        });
      });
      revalidatePath("/invoices");
      revalidatePath(`/invoices/${sale.id}`);
      return { success: "Invoice due date updated." };
    }

    export async function reverseInvoicePaymentAction(input: { paymentId: string; reason: string }) {
      const user = await requireUser();
      if (!user.roles.includes("Super Administrator") && !user.permissions.has("manage_payments")) {
        return { error: "You do not have permission to reverse invoice payments." };
      }
      const parsed = z.object({ paymentId: z.uuid(), reason: z.string().trim().min(5).max(500) }).safeParse(input);
      if (!parsed.success) return { error: "Enter a clear reason for the payment reversal." };
      const prisma = getPrisma();
      try {
        const result = await prisma.$transaction(async (tx) => {
          const payment = await tx.salePayment.findFirst({
            where: {
              id: parsed.data.paymentId,
              amount: { gt: 0 },
              reversalRecord: null,
              creditAllocation: null,
              sale: {
                organizationId: user.organizationId,
                ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
                status: { notIn: ["CANCELLED", "VOID", "REFUNDED", "PARTIALLY_REFUNDED"] },
              },
            },
            include: {
              sale: { select: { id: true, number: true, branchId: true, customerId: true, currencyCode: true, paidAmount: true, balanceAmount: true } },
            },
          });
          if (!payment) {
            const existing = await tx.paymentReversal.findFirst({
              where: {
                originalPaymentId: parsed.data.paymentId,
                sale: {
                  organizationId: user.organizationId,
                  ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
                },
              },
              select: { id: true, saleId: true },
            });
            if (existing) return { message: "Payment was already reversed.", saleId: existing.saleId };
            throw new Error("An eligible invoice payment in your branch scope was not found.");
          }
          if (payment.amount.greaterThan(payment.sale.paidAmount)) throw new Error("The payment exceeds the invoice's recorded paid balance.");
          const now = new Date();
          const period = await tx.fiscalPeriod.findFirst({
            where: { organizationId: user.organizationId, status: "OPEN", startsAt: { lte: now }, endsAt: { gte: now } },
            select: { id: true },
          });
          if (!period) throw new Error("An open fiscal period is required to reverse this payment.");
          const method = payment.method === "CASH" ? "CASH" : "BANK";
          const codes = ["1100", method === "CASH" ? "1000" : "1010"];
          const accounts = await tx.account.findMany({
            where: { organizationId: user.organizationId, code: { in: codes }, isActive: true },
            select: { id: true, code: true },
          });
          const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
          if (codes.some((code) => !accountByCode.has(code))) throw new Error("Configure the customer receivable and cash/bank accounts before reversing payments.");
          const cashSession = method === "CASH" ? await tx.cashSession.findFirst({
            where: { organizationId: user.organizationId, branchId: payment.sale.branchId, status: "OPEN" },
            orderBy: { openedAt: "desc" },
            select: { id: true },
          }) : null;
          if (method === "CASH" && !cashSession) throw new Error("Open this branch's cash register before reversing a cash payment.");
          const reversalPayment = await tx.salePayment.create({
            data: {
              saleId: payment.saleId,
              method: payment.method,
              amount: payment.amount.negated(),
              reference: `REV-${payment.id}`,
              notes: parsed.data.reason,
              paidAt: now,
              recordedById: user.id,
              reversalOfId: payment.id,
              bankAccountId: payment.bankAccountId,
            },
          });
          await tx.paymentReversal.create({
            data: {
              saleId: payment.saleId,
              originalPaymentId: payment.id,
              reversalPaymentId: reversalPayment.id,
              reason: parsed.data.reason,
              actorId: user.id,
            },
          });
          const newPaid = payment.sale.paidAmount.minus(payment.amount).toDecimalPlaces(2);
          const newBalance = payment.sale.balanceAmount.plus(payment.amount).toDecimalPlaces(2);
          const updated = await tx.sale.updateMany({
            where: { id: payment.saleId, paidAmount: { gte: payment.amount } },
            data: { paidAmount: newPaid, balanceAmount: newBalance, status: newPaid.isZero() ? "UNPAID" : "PARTIALLY_PAID" },
          });
          if (updated.count !== 1) throw new Error("Invoice balance changed while reversing the payment. Refresh and retry.");
          const opticalOrder = await tx.opticalOrder.findFirst({
            where: { saleId: payment.saleId, organizationId: user.organizationId },
            select: { id: true },
          });
          if (opticalOrder) {
            const updatedOrder = await tx.opticalOrder.updateMany({
              where: { id: opticalOrder.id, paidAmount: { gte: payment.amount } },
              data: { paidAmount: { decrement: payment.amount } },
            });
            if (updatedOrder.count !== 1) throw new Error("Optical order payment balance is inconsistent. Contact an administrator.");
          }
          if (payment.sale.customerId) {
            await tx.customer.update({
              where: { id: payment.sale.customerId },
              data: { balance: { increment: payment.amount } },
            });
            await tx.customerTimelineEvent.create({
              data: {
                organizationId: user.organizationId,
                customerId: payment.sale.customerId,
                branchId: payment.sale.branchId,
                actorId: user.id,
                type: "PAYMENT_REVERSAL",
                title: `Payment reversed · ${payment.sale.number}`,
                description: `${payment.amount.toFixed(2)} ${payment.sale.currencyCode} payment reversed: ${parsed.data.reason}`,
              },
            });
          }
          if (cashSession) {
            await tx.cashMovement.create({
              data: {
                sessionId: cashSession.id,
                actorId: user.id,
                type: CashMovementType.EXPENSE,
                amount: payment.amount,
                reference: payment.reference || payment.sale.number,
                description: `Reversal of invoice payment ${payment.sale.number}`,
                createdAt: now,
              },
            });
          }
          if (payment.bankAccountId) {
            await tx.bankTransaction.create({
              data: {
                organizationId: user.organizationId,
                branchId: payment.sale.branchId,
                bankAccountId: payment.bankAccountId,
                actorId: user.id,
                salePaymentId: reversalPayment.id,
                type: "PAYMENT_REVERSAL",
                amount: payment.amount.negated(),
                reference: payment.reference || payment.sale.number,
                description: `Reversal of invoice payment ${payment.sale.number}`,
                occurredAt: now,
              },
            });
          }
          await tx.journalEntry.create({
            data: {
              organizationId: user.organizationId,
              branchId: payment.sale.branchId,
              periodId: period.id,
              createdById: user.id,
              postedById: user.id,
              number: `JE-REV-${reversalPayment.id}`,
              entryDate: now,
              description: `Payment reversal ${payment.sale.number}`,
              status: JournalEntryStatus.POSTED,
              sourceType: "SALE_PAYMENT_REVERSAL",
              sourceId: reversalPayment.id,
              postedAt: now,
              lines: {
                create: [
                  { accountId: accountByCode.get("1100")!, debit: payment.amount },
                  { accountId: accountByCode.get(method === "CASH" ? "1000" : "1010")!, credit: payment.amount },
                ],
              },
            },
          });
          await tx.auditLog.create({
            data: {
              organizationId: user.organizationId,
              actorId: user.id,
              action: "sale.payment_reversed",
              entity: "Sale",
              entityId: payment.saleId,
              branchId: payment.sale.branchId,
              metadata: { paymentId: payment.id, reversalPaymentId: reversalPayment.id, amount: payment.amount.toFixed(2), reason: parsed.data.reason },
            },
          });
          return { message: "Payment reversed successfully.", saleId: payment.saleId };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        revalidatePath("/invoices");
        revalidatePath(`/invoices/${result.saleId}`);
        revalidatePath("/customers");
        revalidatePath("/finance");
        revalidatePath("/accounting");
        return { success: result.message };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The invoice changed concurrently. Refresh and retry the reversal." };
        if (error instanceof Error && [
          "An eligible invoice payment",
          "The payment exceeds",
          "An open fiscal",
          "Configure the customer",
          "Open this branch",
          "Invoice balance changed",
        ].some((prefix) => error.message.startsWith(prefix))) return { error: error.message };
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "This payment has already been reversed." };
        throw error;
      }
    }

    export async function recordCustomerAdvanceAction(input: {
      saleId: string;
      amount: string;
      method: string;
      bankAccountId: string;
      receivedAt: string;
      reference: string;
      notes: string;
      idempotencyKey: string;
    }) {
      const user = await requireUser();
      if (!user.roles.includes("Super Administrator") && !user.permissions.has("manage_customer_credit")) {
        return { error: "You do not have permission to record customer advances." };
      }
      const parsed = z.object({
        saleId: z.uuid(),
        amount: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),
        method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL", "OTHER"]),
        bankAccountId: z.union([z.uuid(), z.literal("")]),
        receivedAt: z.iso.date(),
        reference: z.string().trim().max(100),
        notes: z.string().trim().max(500),
        idempotencyKey: z.uuid(),
      }).safeParse(input);
      if (!parsed.success) return { error: "Review the customer advance details." };
      const amount = new Prisma.Decimal(parsed.data.amount);
      if (!amount.greaterThan(0)) return { error: "Advance amount must be greater than zero." };
      const receivedAt = new Date(`${parsed.data.receivedAt}T00:00:00.000Z`);
      if (receivedAt > new Date()) return { error: "Advance date cannot be in the future." };
      const prisma = getPrisma();
      const prior = await prisma.customerCredit.findUnique({
        where: { idempotencyKey: parsed.data.idempotencyKey },
        select: { organizationId: true, branchId: true, customerId: true },
      });
      if (prior) {
        const target = await prisma.sale.findFirst({
          where: {
            id: parsed.data.saleId,
            organizationId: user.organizationId,
            ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
          },
          select: { branchId: true, customerId: true },
        });
        return prior.organizationId === user.organizationId && target?.branchId === prior.branchId && target.customerId === prior.customerId
          ? { success: "Customer advance was already recorded." }
          : { error: "This advance request is not available." };
      }
      try {
        await prisma.$transaction(async (tx) => {
          const sale = await tx.sale.findFirst({
            where: {
              id: parsed.data.saleId,
              organizationId: user.organizationId,
              customerId: { not: null },
              ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
            },
            select: { id: true, customerId: true, branchId: true, currencyCode: true, number: true, branch: { select: { operationalConfig: { select: { paymentMethods: true } } } } },
          });
          if (!sale?.customerId) throw new Error("Choose an invoice linked to a registered customer.");
          const method = parsed.data.method;
          const configuredMethods = sale.branch.operationalConfig?.paymentMethods;
          if (Array.isArray(configuredMethods) && !configuredMethods.includes(method)) {
            throw new Error("A selected payment method is not enabled at this branch.");
          }
          if (method === "CASH" && parsed.data.bankAccountId) throw new Error("Cash advances cannot use a bank account.");
          if (method !== "CASH" && !parsed.data.bankAccountId) throw new Error("Select the bank account receiving this customer advance.");
          if (parsed.data.bankAccountId) {
            const bank = await tx.bankAccount.findFirst({
              where: {
                id: parsed.data.bankAccountId,
                organizationId: user.organizationId,
                isActive: true,
                currencyCode: sale.currencyCode,
                OR: [{ branchId: null }, { branchId: sale.branchId }],
              },
              select: { id: true },
            });
            if (!bank) throw new Error("Select an active bank account for this branch and invoice currency.");
          }
          const period = await tx.fiscalPeriod.findFirst({
            where: { organizationId: user.organizationId, status: "OPEN", startsAt: { lte: receivedAt }, endsAt: { gte: receivedAt } },
            select: { id: true },
          });
          if (!period) throw new Error("An open fiscal period is required for the advance date.");
          const codes = ["2200", method === "CASH" ? "1000" : "1010"];
          const accounts = await tx.account.findMany({
            where: { organizationId: user.organizationId, code: { in: codes }, isActive: true },
            select: { id: true, code: true },
          });
          const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
          if (codes.some((code) => !accountByCode.has(code))) throw new Error("Configure the customer advances and cash/bank accounts before recording an advance.");
          const cashSession = method === "CASH" ? await tx.cashSession.findFirst({
            where: { organizationId: user.organizationId, branchId: sale.branchId, status: "OPEN" },
            orderBy: { openedAt: "desc" },
            select: { id: true },
          }) : null;
          if (method === "CASH" && !cashSession) throw new Error("Open this branch's cash register before recording a cash advance.");
          const credit = await tx.customerCredit.create({
            data: {
              organizationId: user.organizationId,
              branchId: sale.branchId,
              customerId: sale.customerId,
              bankAccountId: parsed.data.bankAccountId || null,
              recordedById: user.id,
              idempotencyKey: parsed.data.idempotencyKey,
              amount,
              balance: amount,
              currencyCode: sale.currencyCode,
              method,
              reference: parsed.data.reference || null,
              notes: parsed.data.notes || null,
              receivedAt,
            },
          });
          await tx.customer.update({ where: { id: sale.customerId }, data: { creditBalance: { increment: amount } } });
          if (cashSession) {
            await tx.cashMovement.create({
              data: { sessionId: cashSession.id, actorId: user.id, type: CashMovementType.INCOME, amount, reference: parsed.data.reference || sale.number, description: `Customer advance ${sale.number}`, createdAt: receivedAt },
            });
          }
          if (parsed.data.bankAccountId) {
            await tx.bankTransaction.create({
              data: {
                organizationId: user.organizationId,
                branchId: sale.branchId,
                bankAccountId: parsed.data.bankAccountId,
                actorId: user.id,
                customerCreditId: credit.id,
                type: "CUSTOMER_ADVANCE",
                amount,
                reference: parsed.data.reference || sale.number,
                description: `Customer advance ${sale.number}`,
                occurredAt: receivedAt,
              },
            });
          }
          await tx.journalEntry.create({
            data: {
              organizationId: user.organizationId,
              branchId: sale.branchId,
              periodId: period.id,
              createdById: user.id,
              postedById: user.id,
              number: `JE-ADV-${credit.id}`,
              entryDate: receivedAt,
              description: `Customer advance ${sale.number}`,
              status: JournalEntryStatus.POSTED,
              sourceType: "CUSTOMER_ADVANCE",
              sourceId: credit.id,
              postedAt: new Date(),
              lines: {
                create: [
                  { accountId: accountByCode.get(method === "CASH" ? "1000" : "1010")!, debit: amount },
                  { accountId: accountByCode.get("2200")!, credit: amount },
                ],
              },
            },
          });
          await tx.customerTimelineEvent.create({
            data: {
              organizationId: user.organizationId,
              customerId: sale.customerId,
              branchId: sale.branchId,
              actorId: user.id,
              type: "CUSTOMER_ADVANCE",
              title: `Customer advance received · ${sale.number}`,
              description: `${amount.toFixed(2)} ${sale.currencyCode} received for future invoice allocation.`,
            },
          });
          await tx.auditLog.create({
            data: {
              organizationId: user.organizationId,
              actorId: user.id,
              action: "customer.advance_recorded",
              entity: "CustomerCredit",
              entityId: credit.id,
              branchId: sale.branchId,
              metadata: { saleId: sale.id, amount: amount.toFixed(2), method },
            },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        revalidatePath("/customers");
        revalidatePath(`/invoices/${parsed.data.saleId}`);
        revalidatePath("/finance");
        revalidatePath("/accounting");
        return { success: "Customer advance recorded." };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Customer balances changed concurrently. Refresh and retry." };
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          const priorRecord = await prisma.customerCredit.findUnique({
            where: { idempotencyKey: parsed.data.idempotencyKey },
            select: { organizationId: true, branchId: true, customerId: true },
          });
          const target = await prisma.sale.findFirst({
            where: {
              id: parsed.data.saleId,
              organizationId: user.organizationId,
              ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
            },
            select: { branchId: true, customerId: true },
          });
          if (priorRecord && priorRecord.organizationId === user.organizationId
            && target?.branchId === priorRecord.branchId && target.customerId === priorRecord.customerId) {
            return { success: "Customer advance was already recorded." };
          }
          return { error: "This advance request has already been processed." };
        }
        if (error instanceof Error && [
          "Choose an invoice",
          "Cash advances",
          "Select the bank",
          "Select an active bank",
          "An open fiscal",
          "Configure the customer advances",
          "Open this branch",
          "A selected payment method",
        ].some((prefix) => error.message.startsWith(prefix))) return { error: error.message };
        throw error;
      }
    }

    export async function allocateCustomerCreditAction(input: { saleId: string; creditId: string; amount: string; idempotencyKey: string }) {
      const user = await requireUser();
      if (!user.roles.includes("Super Administrator") && !user.permissions.has("manage_customer_credit")) {
        return { error: "You do not have permission to allocate customer credit." };
      }
      const parsed = z.object({
        saleId: z.uuid(),
        creditId: z.uuid(),
        amount: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),
        idempotencyKey: z.uuid(),
      }).safeParse(input);
      if (!parsed.success) return { error: "Review the credit allocation details." };
      const amount = new Prisma.Decimal(parsed.data.amount);
      if (!amount.greaterThan(0)) return { error: "Allocation amount must be greater than zero." };
      const prisma = getPrisma();
      const prior = await prisma.salePayment.findUnique({
        where: { idempotencyKey: parsed.data.idempotencyKey },
        include: { sale: { select: { id: true, organizationId: true, branchId: true } }, creditAllocation: { select: { creditId: true } } },
      });
      if (prior) {
        const inScope = prior.sale.organizationId === user.organizationId
          && (user.scopeAllBranches || user.branchIds.includes(prior.sale.branchId));
        return inScope && prior.saleId === parsed.data.saleId && prior.creditAllocation?.creditId === parsed.data.creditId
          ? { success: "Customer credit allocation was already recorded." }
          : { error: "This credit allocation request is not available." };
      }
      try {
        await prisma.$transaction(async (tx) => {
          const sale = await tx.sale.findFirst({
            where: {
              id: parsed.data.saleId,
              organizationId: user.organizationId,
              customerId: { not: null },
              balanceAmount: { gt: 0 },
              status: { notIn: ["CANCELLED", "VOID", "REFUNDED", "PARTIALLY_REFUNDED"] },
              ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
            },
            select: { id: true, number: true, branchId: true, customerId: true, currencyCode: true, paidAmount: true, balanceAmount: true },
          });
          if (!sale?.customerId) throw new Error("An outstanding invoice linked to a customer is required.");
          const credit = await tx.customerCredit.findFirst({
            where: {
              id: parsed.data.creditId,
              organizationId: user.organizationId,
              customerId: sale.customerId,
              branchId: sale.branchId,
              currencyCode: sale.currencyCode,
              balance: { gte: amount },
            },
            select: { id: true, balance: true, customerId: true },
          });
          if (!credit) throw new Error("The customer has no matching advance with enough remaining credit.");
          if (amount.greaterThan(sale.balanceAmount)) throw new Error("Allocation cannot exceed the invoice balance.");
          const now = new Date();
          const period = await tx.fiscalPeriod.findFirst({
            where: { organizationId: user.organizationId, status: "OPEN", startsAt: { lte: now }, endsAt: { gte: now } },
            select: { id: true },
          });
          if (!period) throw new Error("An open fiscal period is required to allocate customer credit.");
          const accounts = await tx.account.findMany({
            where: { organizationId: user.organizationId, code: { in: ["1100", "2200"] }, isActive: true },
            select: { id: true, code: true },
          });
          const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
          if (!accountByCode.has("1100") || !accountByCode.has("2200")) throw new Error("Configure the customer receivable and advances accounts before allocation.");
          const payment = await tx.salePayment.create({
            data: {
              saleId: sale.id,
              method: "CUSTOMER_CREDIT",
              amount,
              reference: `CREDIT-${parsed.data.idempotencyKey}`,
              notes: `Allocated customer credit ${credit.id}`,
              paidAt: now,
              idempotencyKey: parsed.data.idempotencyKey,
              recordedById: user.id,
            },
          });
          await tx.customerCreditAllocation.create({
            data: { creditId: credit.id, saleId: sale.id, paymentId: payment.id, amount, allocatedById: user.id, customerId: sale.customerId },
          });
          const changedCredit = await tx.customerCredit.updateMany({
            where: { id: credit.id, balance: { gte: amount } },
            data: { balance: { decrement: amount } },
          });
          if (changedCredit.count !== 1) throw new Error("Customer credit changed concurrently. Refresh and retry.");
          const updatedSale = await tx.sale.updateMany({
            where: { id: sale.id, balanceAmount: { gte: amount } },
            data: {
              paidAmount: { increment: amount },
              balanceAmount: { decrement: amount },
              ...(sale.balanceAmount.equals(amount) ? { status: "COMPLETED" } : {}),
            },
          });
          if (updatedSale.count !== 1) throw new Error("Invoice balance changed concurrently. Refresh and retry.");
          await tx.opticalOrder.updateMany({
            where: { saleId: sale.id, organizationId: user.organizationId },
            data: { paidAmount: { increment: amount } },
          });
          const customerChanged = await tx.customer.updateMany({
            where: { id: sale.customerId, creditBalance: { gte: amount }, balance: { gte: amount } },
            data: { creditBalance: { decrement: amount }, balance: { decrement: amount } },
          });
          if (customerChanged.count !== 1) throw new Error("Customer receivable or credit balance is inconsistent. Contact an administrator.");
          await tx.journalEntry.create({
            data: {
              organizationId: user.organizationId,
              branchId: sale.branchId,
              periodId: period.id,
              createdById: user.id,
              postedById: user.id,
              number: `JE-ALLOC-${payment.id}`,
              entryDate: now,
              description: `Customer credit allocated to ${sale.number}`,
              status: JournalEntryStatus.POSTED,
              sourceType: "CUSTOMER_CREDIT_ALLOCATION",
              sourceId: payment.id,
              postedAt: now,
              lines: {
                create: [
                  { accountId: accountByCode.get("2200")!, debit: amount },
                  { accountId: accountByCode.get("1100")!, credit: amount },
                ],
              },
            },
          });
          await tx.customerTimelineEvent.create({
            data: {
              organizationId: user.organizationId,
              customerId: sale.customerId,
              branchId: sale.branchId,
              actorId: user.id,
              type: "CREDIT_ALLOCATION",
              title: `Customer credit applied · ${sale.number}`,
              description: `${amount.toFixed(2)} ${sale.currencyCode} applied from customer advance.`,
            },
          });
          await tx.auditLog.create({
            data: {
              organizationId: user.organizationId,
              actorId: user.id,
              action: "customer.credit_allocated",
              entity: "Sale",
              entityId: sale.id,
              branchId: sale.branchId,
              metadata: { creditId: credit.id, paymentId: payment.id, amount: amount.toFixed(2) },
            },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        revalidatePath("/invoices");
        revalidatePath(`/invoices/${parsed.data.saleId}`);
        revalidatePath("/customers");
        revalidatePath("/accounting");
        return { success: "Customer credit allocated to the invoice." };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Customer credit or invoice balance changed concurrently. Refresh and retry." };
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          const existing = await prisma.salePayment.findUnique({
            where: { idempotencyKey: parsed.data.idempotencyKey },
            include: { sale: { select: { id: true, organizationId: true, branchId: true } }, creditAllocation: { select: { creditId: true } } },
          });
          const inScope = existing && existing.sale.organizationId === user.organizationId
            && (user.scopeAllBranches || user.branchIds.includes(existing.sale.branchId));
          if (existing && inScope && existing.saleId === parsed.data.saleId && existing.creditAllocation?.creditId === parsed.data.creditId) {
            return { success: "Customer credit allocation was already recorded." };
          }
          return { error: "This credit allocation request has already been processed." };
        }
        if (error instanceof Error && [
          "An outstanding invoice",
          "The customer has no matching",
          "Allocation cannot",
          "An open fiscal",
          "Configure the customer",
          "Customer credit changed",
          "Invoice balance changed",
          "Customer receivable or credit balance",
        ].some((prefix) => error.message.startsWith(prefix))) return { error: error.message };
        throw error;
      }
}
