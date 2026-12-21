"use server";

import { randomBytes } from "node:crypto";
import { CashMovementType, InventoryCountStatus, Prisma, SupplierInvoiceStatus, SupplierLedgerEntryType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { createAccountingDraft } from "@/lib/accounting-drafts";
import { calculateCashSessionBalance } from "@/lib/finance-metrics";
import { findAccessibleActiveFinanceBranch } from "@/lib/finance-access";
import { getPrisma } from "@/lib/prisma";

const inventoryScope = (branchIds: string[], scopeAllBranches: boolean) => scopeAllBranches
  ? {}
  : { userAccess: { some: { branchId: { in: branchIds } } } };

export async function receiveInventoryBatchAction(input: {
  branchId: string;
  warehouseId: string;
  productId: string;
  variantId?: string;
  lotNumber: string;
  expiryDate: string;
  quantity: number;
  unitCost: string;
}) {
  const user = await requirePermission("manage_inventory");
  const parsed = z.object({
    branchId: z.uuid(),
    warehouseId: z.uuid(),
    productId: z.uuid(),
    variantId: z.uuid().optional(),
    lotNumber: z.string().trim().min(1).max(80),
    expiryDate: z.iso.date(),
    quantity: z.number().int().min(1).max(100000),
    unitCost: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the batch details." };

  const prisma = getPrisma();
  const [branch, warehouse, product, variant] = await Promise.all([
    prisma.branch.findFirst({
      where: { id: parsed.data.branchId, organizationId: user.organizationId, status: "ACTIVE", ...inventoryScope(user.branchIds, user.scopeAllBranches) },
      select: { id: true },
    }),
    prisma.warehouse.findFirst({ where: { id: parsed.data.warehouseId, branchId: parsed.data.branchId, status: "ACTIVE" }, select: { id: true } }),
    prisma.product.findFirst({ where: { id: parsed.data.productId, organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, sku: true, purchaseCost: true } }),
    parsed.data.variantId ? prisma.productVariant.findFirst({ where: { id: parsed.data.variantId, productId: parsed.data.productId, status: "ACTIVE" }, select: { id: true, sku: true, purchaseCost: true } }) : Promise.resolve(null),
  ]);
  if (!branch || !warehouse || !product) return { error: "Select an active branch, warehouse and product within your access." };
  if (parsed.data.variantId && !variant) return { error: "Select an active variant belonging to this product." };
  const expiryDate = new Date(`${parsed.data.expiryDate}T00:00:00.000Z`);
  if (expiryDate <= new Date(new Date().toISOString().slice(0, 10))) return { error: "Received batch expiry must be a future date." };
  const unitCost = parsed.data.unitCost ? new Prisma.Decimal(parsed.data.unitCost) : variant?.purchaseCost ?? product.purchaseCost;
  const number = `LOT-${randomBytes(4).toString("hex").toUpperCase()}`;

  try {
    await prisma.$transaction(async (tx) => {
      let balance = await tx.inventoryBalance.findFirst({
        where: { branchId: branch.id, warehouseId: warehouse.id, productId: product.id, variantId: variant?.id ?? null },
        select: { id: true, onHand: true, version: true },
      });
      if (!balance) {
        balance = await tx.inventoryBalance.create({
          data: { branchId: branch.id, warehouseId: warehouse.id, productId: product.id, variantId: variant?.id ?? null },
          select: { id: true, onHand: true, version: true },
        });
      }
      const batch = await tx.inventoryBatch.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          warehouseId: warehouse.id,
          inventoryBalanceId: balance.id,
          productId: product.id,
          variantId: variant?.id ?? null,
          lotNumber: parsed.data.lotNumber,
          expiryDate,
          quantityReceived: parsed.data.quantity,
          quantityRemaining: parsed.data.quantity,
          unitCost,
        },
      });
      const updated = await tx.inventoryBalance.updateMany({
        where: { id: balance.id, version: balance.version },
        data: { onHand: { increment: parsed.data.quantity }, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new Error("Inventory changed during batch receipt. Refresh and retry.");
      await tx.inventoryMovement.create({
        data: {
          balanceId: balance.id,
          batchId: batch.id,
          quantity: parsed.data.quantity,
          previous: balance.onHand,
          next: balance.onHand + parsed.data.quantity,
          type: "PURCHASE_RECEIPT",
          reason: `Batch receipt: ${parsed.data.lotNumber}`,
          reference: number,
          actorId: user.id,
        },
      });
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "inventory.batch_received", entity: "InventoryBatch", entityId: batch.id, branchId: branch.id, metadata: { lotNumber: batch.lotNumber, quantity: batch.quantityReceived, expiryDate: batch.expiryDate?.toISOString() } },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Inventory changed concurrently. Refresh and retry the receipt." };
    if (error instanceof Error && error.message.startsWith("Inventory changed")) return { error: error.message };
    throw error;
  }
  revalidatePath("/inventory");
  revalidatePath(`/branches/${branch.id}`);
  revalidatePath("/dashboard");
  return { success: `Received ${parsed.data.quantity} units into lot ${parsed.data.lotNumber}.` };
}

export async function writeOffExpiredBatchAction(input: { batchId: string; quantity: number }) {
  const user = await requirePermission("manage_inventory");
  const parsed = z.object({ batchId: z.uuid(), quantity: z.number().int().min(1).max(100000) }).safeParse(input);
  if (!parsed.success) return { error: "Enter a valid write-off quantity." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const batch = await tx.inventoryBatch.findFirst({
        where: {
          id: parsed.data.batchId,
          organizationId: user.organizationId,
          status: "ACTIVE",
          branch: inventoryScope(user.branchIds, user.scopeAllBranches),
        },
        include: { inventoryBalance: { select: { id: true, onHand: true, reserved: true, version: true } } },
      });
      if (!batch || !batch.expiryDate || batch.expiryDate > new Date(new Date().toISOString().slice(0, 10))) throw new Error("Only expired batches can be written off.");
      if (parsed.data.quantity > batch.quantityRemaining) throw new Error("Write-off quantity exceeds the lot's remaining quantity.");
      if (parsed.data.quantity > batch.inventoryBalance.onHand - batch.inventoryBalance.reserved) throw new Error("Write-off would consume reserved stock.");
      const changed = await tx.inventoryBalance.updateMany({
        where: { id: batch.inventoryBalance.id, version: batch.inventoryBalance.version, onHand: { gte: parsed.data.quantity } },
        data: { onHand: { decrement: parsed.data.quantity }, version: { increment: 1 } },
      });
      if (changed.count !== 1) throw new Error("Inventory changed during write-off. Refresh and retry.");
      const batchChanged = await tx.inventoryBatch.updateMany({
        where: { id: batch.id, version: batch.version, quantityRemaining: { gte: parsed.data.quantity } },
        data: { quantityRemaining: { decrement: parsed.data.quantity }, version: { increment: 1 } },
      });
      if (batchChanged.count !== 1) throw new Error("Batch quantity changed during write-off. Refresh and retry.");
      await tx.inventoryMovement.create({
        data: { balanceId: batch.inventoryBalance.id, batchId: batch.id, quantity: -parsed.data.quantity, previous: batch.inventoryBalance.onHand, next: batch.inventoryBalance.onHand - parsed.data.quantity, type: "LOSS", reason: "Expired inventory write-off", reference: batch.lotNumber, actorId: user.id },
      });
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "inventory.batch_expired_writeoff", entity: "InventoryBatch", entityId: batch.id, branchId: batch.branchId, metadata: { quantity: parsed.data.quantity, lotNumber: batch.lotNumber } },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Inventory changed concurrently. Refresh and retry the write-off." };
    if (error instanceof Error && (
      error.message.startsWith("Only expired") ||
      error.message.startsWith("Write-off") ||
      error.message.startsWith("Inventory changed") ||
      error.message.startsWith("Batch quantity changed")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  return { success: "Expired stock written off with an inventory movement record." };
}

export async function startInventoryCountAction(input: { branchId: string; warehouseId: string }) {
  const user = await requirePermission("manage_inventory");
  const parsed = z.object({ branchId: z.uuid(), warehouseId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid branch and warehouse." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({
    where: { id: parsed.data.branchId, organizationId: user.organizationId, status: "ACTIVE", ...inventoryScope(user.branchIds, user.scopeAllBranches) },
    select: { id: true },
  });
  if (!branch) return { error: "You do not have access to count this branch." };
  const warehouse = await prisma.warehouse.findFirst({ where: { id: parsed.data.warehouseId, branchId: branch.id, status: "ACTIVE" }, select: { id: true } });
  if (!warehouse) return { error: "Choose an active warehouse in this branch." };
  const balances = await prisma.inventoryBalance.findMany({
    where: { branchId: branch.id, warehouseId: warehouse.id },
    select: { id: true, onHand: true, version: true },
    orderBy: { id: "asc" },
    take: 5001,
  });
  if (!balances.length) return { error: "This warehouse has no stock balances to count." };
  if (balances.length > 5000) return { error: "This warehouse exceeds the 5,000-line count limit. Narrow the stock count first." };
  const number = `IC-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const count = await prisma.$transaction(async (tx) => {
    const created = await tx.inventoryCount.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        warehouseId: warehouse.id,
        number,
        startedBy: user.id,
        items: { create: balances.map((balance) => ({ inventoryBalanceId: balance.id, expectedQuantity: balance.onHand, balanceVersion: balance.version })) },
      },
      select: { id: true, number: true },
    });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "inventory.count_started", entity: "InventoryCount", entityId: created.id, branchId: branch.id, metadata: { warehouseId: warehouse.id, lineCount: balances.length } },
    });
    return created;
  });
  revalidatePath("/inventory");
  return { success: `Count ${number} started.`, countId: count.id };
}

export async function saveInventoryCountAction(input: { countId: string; items: { itemId: string; countedQuantity: number }[] }) {
  const user = await requirePermission("manage_inventory");
  const parsed = z.object({
    countId: z.uuid(),
    items: z.array(z.object({ itemId: z.uuid(), countedQuantity: z.number().int().min(0).max(100000) })).min(1).max(5000),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter non-negative whole-number counts." };
  if (new Set(parsed.data.items.map((item) => item.itemId)).size !== parsed.data.items.length) return { error: "Each count line can only be submitted once." };
  const prisma = getPrisma();
  const count = await prisma.inventoryCount.findFirst({
    where: {
      id: parsed.data.countId,
      organizationId: user.organizationId,
      status: InventoryCountStatus.DRAFT,
      branch: inventoryScope(user.branchIds, user.scopeAllBranches),
    },
    select: { id: true },
  });
  if (!count) return { error: "Draft count not found in your branch scope." };
  await prisma.$transaction(async (tx) => {
    for (const item of parsed.data.items) {
      const changed = await tx.inventoryCountItem.updateMany({
        where: { id: item.itemId, countId: count.id },
        data: { countedQuantity: item.countedQuantity },
      });
      if (changed.count !== 1) throw new Error("One or more submitted lines do not belong to this count.");
    }
  });
  revalidatePath("/inventory");
  return { success: "Counted quantities saved." };
}

export async function completeInventoryCountAction(countId: string) {
  const user = await requirePermission("manage_inventory");
  const parsed = z.uuid().safeParse(countId);
  if (!parsed.success) return { error: "Select a valid inventory count." };
  const prisma = getPrisma();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const count = await tx.inventoryCount.findFirst({
        where: {
          id: parsed.data,
          organizationId: user.organizationId,
          status: "DRAFT",
          branch: inventoryScope(user.branchIds, user.scopeAllBranches),
        },
        include: { items: { include: { inventoryBalance: { include: { batches: { where: { status: "ACTIVE" }, select: { quantityRemaining: true } } } } } } },
      });
      if (!count) throw new Error("Draft count not found in your branch scope.");
      if (!count.items.length || count.items.some((item) => item.countedQuantity === null)) throw new Error("Enter a count for every line before completing this count.");
      for (const item of count.items) {
        const balance = item.inventoryBalance;
        const counted = item.countedQuantity;
        if (counted === null) throw new Error("Enter a count for every line before completing this count.");
        if (balance.version !== item.balanceVersion) throw new Error("Stock moved after this count started. Start a fresh count to reconcile safely.");
        if (counted < balance.reserved) throw new Error("Counted quantity cannot be below the quantity reserved for orders.");
        const batchedUnits = balance.batches.reduce((sum, batch) => sum + batch.quantityRemaining, 0);
        if (counted < batchedUnits) throw new Error("Counted quantity is below tracked lot stock. Write off or correct lots before reconciling.");
        const difference = counted - item.expectedQuantity;
        if (difference !== 0) {
          const updated = await tx.inventoryBalance.updateMany({
            where: { id: balance.id, version: item.balanceVersion },
            data: { onHand: counted, version: { increment: 1 } },
          });
          if (updated.count !== 1) throw new Error("Stock moved after this count started. Start a fresh count to reconcile safely.");
          await tx.inventoryMovement.create({
            data: { balanceId: balance.id, quantity: difference, previous: balance.onHand, next: counted, type: "COUNT_ADJUSTMENT", reason: `Physical count ${count.number}`, reference: count.number, actorId: user.id },
          });
        }
        await tx.inventoryCountItem.update({ where: { id: item.id }, data: { difference } });
      }
      const changed = await tx.inventoryCount.updateMany({
        where: { id: count.id, status: "DRAFT" },
        data: { status: "COMPLETED", completedBy: user.id, completedAt: new Date() },
      });
      if (changed.count !== 1) throw new Error("Count status changed while reconciling. Refresh and retry.");
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "inventory.count_completed", entity: "InventoryCount", entityId: count.id, branchId: count.branchId, metadata: { lines: count.items.length } },
      });
      return count.number;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    revalidatePath("/pos");
    return { success: `Count ${result} completed and differences posted to the inventory ledger.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Inventory changed concurrently. Refresh and retry the count." };
    if (error instanceof Error && (
      error.message.startsWith("Draft count") || error.message.startsWith("Enter a count") ||
      error.message.startsWith("Stock moved") || error.message.startsWith("Counted quantity") ||
      error.message.startsWith("Count status") || error.message.startsWith("Counted quantity is")
    )) return { error: error.message };
    throw error;
  }
}

const invoiceSchema = z.object({
  purchaseOrderId: z.uuid(),
  supplierInvoiceNumber: z.string().trim().min(1).max(80),
  issuedAt: z.iso.date(),
  dueAt: z.union([z.iso.date(), z.literal("")]).optional(),
  items: z.array(z.object({ purchaseOrderItemId: z.uuid(), quantity: z.number().int().min(1).max(100000) })).min(1).max(100),
}).superRefine((invoice, context) => {
  if (new Set(invoice.items.map((item) => item.purchaseOrderItemId)).size !== invoice.items.length) context.addIssue({ code: "custom", message: "An order line can only appear once per invoice." });
});

export async function createSupplierInvoiceAction(input: {
  purchaseOrderId: string;
  supplierInvoiceNumber: string;
  issuedAt: string;
  dueAt: string;
  items: { purchaseOrderItemId: string; quantity: number }[];
}) {
  const user = await requirePermission("manage_payments");
  const parsed = invoiceSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the supplier invoice details." };
  const prisma = getPrisma();
  let accountingWarning = "";
  try {
    const invoice = await prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findFirst({
        where: {
          id: parsed.data.purchaseOrderId,
          organizationId: user.organizationId,
          status: { in: ["PARTIALLY_RECEIVED", "RECEIVED"] },
          ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
        },
        include: { items: true },
      });
      if (!order) throw new Error("Select an order with received goods in your branch scope.");
      const itemMap = new Map(order.items.map((item) => [item.id, item]));
      let subtotal = new Prisma.Decimal(0);
      let tax = new Prisma.Decimal(0);
      const lines = parsed.data.items.map((requested) => {
        const orderItem = itemMap.get(requested.purchaseOrderItemId);
        if (!orderItem) throw new Error("Invoice lines must belong to the selected purchase order.");
        if (requested.quantity > orderItem.quantityReceived - orderItem.quantityInvoiced) throw new Error(`Invoice quantity exceeds received and uninvoiced units for item ${orderItem.id}.`);
        const supplierNet = orderItem.supplierUnitCost.mul(requested.quantity);
        const net = supplierNet.mul(order.exchangeRate).toDecimalPlaces(2);
        const taxAmount = net.mul(orderItem.taxRate).div(100).toDecimalPlaces(2);
        subtotal = subtotal.plus(net);
        tax = tax.plus(taxAmount);
        return { orderItem, quantity: requested.quantity };
      });
      const total = subtotal.plus(tax).toDecimalPlaces(2);
      const created = await tx.supplierInvoice.create({
        data: {
          organizationId: user.organizationId,
          supplierId: order.supplierId,
          branchId: order.branchId,
          purchaseOrderId: order.id,
          supplierInvoiceNumber: parsed.data.supplierInvoiceNumber,
          issuedAt: new Date(`${parsed.data.issuedAt}T00:00:00.000Z`),
          dueAt: parsed.data.dueAt ? new Date(`${parsed.data.dueAt}T00:00:00.000Z`) : null,
          subtotal: subtotal.toDecimalPlaces(2),
          tax: tax.toDecimalPlaces(2),
          total,
          currencyCode: order.currencyCode,
          exchangeRate: order.exchangeRate,
          baseCurrencyTotal: total,
          items: { create: lines.map(({ orderItem, quantity }) => ({ purchaseOrderItemId: orderItem.id, quantity, unitCost: orderItem.supplierUnitCost, taxRate: orderItem.taxRate })) },
        },
      });
      for (const { orderItem, quantity } of lines) {
        await tx.purchaseOrderItem.update({ where: { id: orderItem.id }, data: { quantityInvoiced: { increment: quantity } } });
      }
      const period = await tx.fiscalPeriod.findFirst({
        where: {
          organizationId: user.organizationId,
          startsAt: { lte: created.issuedAt },
          endsAt: { gte: created.issuedAt },
          status: "OPEN",
        },
        select: { id: true },
      });
      const accounts = await tx.account.findMany({
        where: { organizationId: user.organizationId, code: { in: ["1200", "1110", "2000"] }, isActive: true },
        select: { id: true, code: true },
      });
      const accountIds = new Map(accounts.map((account) => [account.code, account.id]));
      const inventoryAccountId = accountIds.get("1200");
      const inputTaxAccountId = accountIds.get("1110");
      const payableAccountId = accountIds.get("2000");
      if (!period || !inventoryAccountId || !inputTaxAccountId || !payableAccountId) {
        accountingWarning = !period
          ? " Accounting draft was not created: no open fiscal period covers the invoice date."
          : " Accounting draft was not created: initialize the chart of accounts.";
      } else {
        await createAccountingDraft(tx, {
          organizationId: user.organizationId,
          branchId: order.branchId,
          periodId: period.id,
          createdById: user.id,
          number: `SUP-INV-${created.id}`,
          entryDate: created.issuedAt,
          description: `Supplier invoice · ${created.supplierInvoiceNumber}`,
          sourceType: "SUPPLIER_INVOICE",
          sourceId: created.id,
          lines: [
            { accountId: inventoryAccountId, debit: created.subtotal, credit: new Prisma.Decimal(0), description: `Inventory · ${created.supplierInvoiceNumber}` },
            ...(created.tax.greaterThan(0) ? [{ accountId: inputTaxAccountId, debit: created.tax, credit: new Prisma.Decimal(0), description: `Input tax · ${created.supplierInvoiceNumber}` }] : []),
            { accountId: payableAccountId, debit: new Prisma.Decimal(0), credit: created.total, description: `Supplier payable · ${created.supplierInvoiceNumber}` },
          ],
        });
      }
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "supplier.invoice_recorded", entity: "SupplierInvoice", entityId: created.id, branchId: order.branchId, metadata: { supplierInvoiceNumber: created.supplierInvoiceNumber, total: total.toFixed(2), purchaseOrderId: order.id, accountingWarning: accountingWarning || null } },
      });
      return created;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/suppliers");
    revalidatePath("/purchasing");
    return { success: `Supplier invoice ${invoice.supplierInvoiceNumber} recorded.${accountingWarning}` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "That supplier invoice number is already recorded." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Order quantities changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Select an order") || error.message.startsWith("Invoice lines") ||
      error.message.startsWith("Invoice quantity")
    )) return { error: error.message };
    throw error;
  }
}

export async function recordSupplierPaymentAction(input: {
  supplierId: string;
  invoiceId: string;
  amount: string;
  method: string;
  branchId: string;
  bankAccountId: string;
  exchangeRate: string;
  reference: string;
  paidAt: string;
}) {
  const user = await requirePermission("manage_payments");
  const parsed = z.object({
    supplierId: z.uuid(),
    invoiceId: z.union([z.uuid(), z.literal("")]),
    amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    method: z.enum(["BANK_TRANSFER", "CASH", "CARD", "CHEQUE"]),
    branchId: z.uuid(),
    bankAccountId: z.union([z.uuid(), z.literal("")]),
    exchangeRate: z.string().regex(/^\d+(?:\.\d{1,8})?$/),
    reference: z.string().trim().max(100),
    paidAt: z.iso.date(),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review payment details." };
  const amount = new Prisma.Decimal(parsed.data.amount);
  const exchangeRate = new Prisma.Decimal(parsed.data.exchangeRate);
  if (!amount.greaterThan(0)) return { error: "Payment amount must be greater than zero." };
  if (!exchangeRate.greaterThan(0)) return { error: "Exchange rate must be greater than zero." };
  if (parsed.data.paidAt > new Date().toISOString().slice(0, 10)) return { error: "Payment date cannot be in the future." };
  const prisma = getPrisma();
  let accountingWarning = "";
  try {
    await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findFirst({
        where: { id: parsed.data.supplierId, organizationId: user.organizationId },
        select: { id: true, balance: true, name: true, currencyCode: true },
      });
      if (!supplier) throw new Error("Supplier not found.");
      const branch = await findAccessibleActiveFinanceBranch(tx, {
        organizationId: user.organizationId,
        branchId: parsed.data.branchId,
        scopeAllBranches: user.scopeAllBranches,
        branchIds: user.branchIds,
      });
      if (!branch) throw new Error("Choose an active branch in your access scope.");
      if (supplier.balance.lessThan(amount)) throw new Error("Payment cannot exceed the supplier's outstanding balance.");
      let invoice: { id: string; branchId: string; supplierId: string; supplierInvoiceNumber: string; total: Prisma.Decimal; paidAmount: Prisma.Decimal } | null = null;
      if (parsed.data.invoiceId) {
        invoice = await tx.supplierInvoice.findFirst({
          where: {
            id: parsed.data.invoiceId,
            supplierId: supplier.id,
            organizationId: user.organizationId,
            status: { not: SupplierInvoiceStatus.VOID },
            ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
          },
          select: { id: true, branchId: true, supplierId: true, supplierInvoiceNumber: true, total: true, paidAmount: true },
        });
        if (!invoice) throw new Error("Invoice not found for this supplier.");
        if (invoice.branchId !== branch.id) throw new Error("Choose the branch assigned to the supplier invoice.");
        if (invoice.total.minus(invoice.paidAmount).lessThan(amount)) throw new Error("Payment exceeds the invoice's outstanding amount.");
      }
      const organization = await tx.organization.findUniqueOrThrow({
        where: { id: user.organizationId },
        select: { baseCurrencyCode: true },
      });
      const isCash = parsed.data.method === "CASH";
      if (isCash && (supplier.currencyCode !== organization.baseCurrencyCode || !exchangeRate.equals(1))) {
        throw new Error("Cash supplier payments must use the organization's base currency at a 1:1 rate.");
      }
      if (supplier.currencyCode === organization.baseCurrencyCode && !exchangeRate.equals(1)) {
        throw new Error("Base-currency supplier payments must use a 1:1 exchange rate.");
      }
      const bankAccount = isCash ? null : await tx.bankAccount.findFirst({
        where: {
          id: parsed.data.bankAccountId || undefined,
          organizationId: user.organizationId,
          currencyCode: supplier.currencyCode,
          isActive: true,
          OR: [{ branchId: branch.id }, { branchId: null }],
        },
        select: { id: true, currencyCode: true },
      });
      if (!isCash && !bankAccount) throw new Error("Select an active bank account in the supplier's currency and branch scope.");
      if (isCash && parsed.data.bankAccountId) throw new Error("Cash payments cannot use a bank account.");
      const paymentBranchId = branch.id;
      const baseCurrencyAmount = amount.mul(exchangeRate).toDecimalPlaces(2);
      let cashSession: { id: string; movements: { type: CashMovementType; amount: Prisma.Decimal }[] } | null = null;
      if (isCash) {
        cashSession = await tx.cashSession.findFirst({
          where: { organizationId: user.organizationId, branchId: branch.id, status: "OPEN" },
          include: { movements: { select: { type: true, amount: true } } },
          orderBy: { openedAt: "desc" },
        });
        if (!cashSession) throw new Error("Open a cash register for this branch before recording a cash supplier payment.");
        if (calculateCashSessionBalance(cashSession.movements).lessThan(amount)) {
          throw new Error("Supplier payment exceeds the open cash register's available balance.");
        }
      } else if (!parsed.data.bankAccountId) {
        throw new Error("Choose a bank account for this payment method.");
      }
      const updated = await tx.supplier.updateMany({
        where: { id: supplier.id, organizationId: user.organizationId, balance: { gte: amount } },
        data: { balance: { decrement: amount } },
      });
      if (updated.count !== 1) throw new Error("Supplier balance changed during payment. Refresh and retry.");
      const payment = await tx.supplierPayment.create({
        data: {
          organizationId: user.organizationId,
          supplierId: supplier.id,
          invoiceId: invoice?.id ?? null,
          amount,
          currencyCode: supplier.currencyCode,
          exchangeRate,
          baseCurrencyAmount,
          method: parsed.data.method,
          reference: parsed.data.reference || null,
          paidAt: new Date(`${parsed.data.paidAt}T00:00:00.000Z`),
          actorId: user.id,
        },
      });
      if (cashSession) {
        await tx.cashMovement.create({
          data: {
            sessionId: cashSession.id,
            actorId: user.id,
            supplierPaymentId: payment.id,
            type: CashMovementType.EXPENSE,
            amount,
            reference: parsed.data.reference || `SUP-PAY-${payment.id.slice(0, 8).toUpperCase()}`,
            description: `Supplier payment · ${supplier.name}`,
            createdAt: new Date(`${parsed.data.paidAt}T00:00:00.000Z`),
          },
        });
      } else if (bankAccount) {
        await tx.bankTransaction.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch.id,
            bankAccountId: bankAccount.id,
            actorId: user.id,
            supplierPaymentId: payment.id,
            type: "SUPPLIER_PAYMENT_OUT",
            amount: amount.negated(),
            reference: parsed.data.reference || `SUP-PAY-${payment.id.slice(0, 8).toUpperCase()}`,
            description: `Supplier payment · ${supplier.name}`,
            occurredAt: new Date(`${parsed.data.paidAt}T00:00:00.000Z`),
          },
        });
      }
      if (invoice) {
        const paidAmount = invoice.paidAmount.plus(amount);
        await tx.supplierInvoice.update({
          where: { id: invoice.id },
          data: { paidAmount, status: paidAmount.equals(invoice.total) ? "PAID" : "PARTIALLY_PAID" },
        });
      }
      await tx.supplierLedgerEntry.create({
        data: {
          organizationId: user.organizationId,
          supplierId: supplier.id,
          branchId: paymentBranchId,
          type: "PAYMENT",
          reference: payment.reference ?? `PAY-${payment.id.slice(0, 8).toUpperCase()}`,
          description: invoice ? `Payment against invoice ${invoice.supplierInvoiceNumber}` : "Supplier account payment",
          amount: amount.negated(),
          createdAt: new Date(`${parsed.data.paidAt}T00:00:00.000Z`),
        },
      });
      const paidAt = new Date(`${parsed.data.paidAt}T00:00:00.000Z`);
      const period = await tx.fiscalPeriod.findFirst({
        where: {
          organizationId: user.organizationId,
          startsAt: { lte: paidAt },
          endsAt: { gte: paidAt },
          status: "OPEN",
        },
        select: { id: true },
      });
      const accounts = await tx.account.findMany({
        where: {
          organizationId: user.organizationId,
          code: { in: ["2000", parsed.data.method === "CASH" ? "1000" : "1010"] },
          isActive: true,
        },
        select: { id: true, code: true },
      });
      const accountIds = new Map(accounts.map((account) => [account.code, account.id]));
      const paymentAccountId = accountIds.get(parsed.data.method === "CASH" ? "1000" : "1010");
      const payableAccountId = accountIds.get("2000");
      if (!period || !paymentAccountId || !payableAccountId) {
        accountingWarning = !period
          ? " Accounting draft was not created: no open fiscal period covers the payment date."
          : " Accounting draft was not created: initialize the chart of accounts.";
      } else {
        await createAccountingDraft(tx, {
          organizationId: user.organizationId,
          branchId: paymentBranchId,
          periodId: period.id,
          createdById: user.id,
          number: `SUP-PAY-${payment.id}`,
          entryDate: paidAt,
          description: `Supplier payment · ${supplier.name}${invoice ? ` · invoice ${invoice.supplierInvoiceNumber}` : ""}`,
          sourceType: "SUPPLIER_PAYMENT",
          sourceId: payment.id,
          lines: [
            { accountId: payableAccountId, debit: payment.baseCurrencyAmount, credit: new Prisma.Decimal(0), description: `Supplier payable · ${supplier.name}` },
            { accountId: paymentAccountId, debit: new Prisma.Decimal(0), credit: payment.baseCurrencyAmount, description: `${parsed.data.method} payment · ${supplier.name}` },
          ],
        });
      }
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "supplier.payment_recorded", entity: "SupplierPayment", entityId: payment.id, branchId: paymentBranchId, metadata: { supplierId: supplier.id, amount: amount.toFixed(2), invoiceId: invoice?.id ?? null, method: parsed.data.method, accountingWarning: accountingWarning || null } },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Supplier account changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Supplier not found") || error.message.startsWith("Payment cannot") ||
      error.message.startsWith("Invoice not found") || error.message.startsWith("Payment exceeds") ||
      error.message.startsWith("Supplier balance changed") || error.message.startsWith("Choose the branch") ||
      error.message.startsWith("Choose an active branch") || error.message.startsWith("Cash supplier") ||
      error.message.startsWith("Base-currency supplier") ||
      error.message.startsWith("Select an active bank") || error.message.startsWith("Cash payments") ||
      error.message.startsWith("Open a cash register") || error.message.startsWith("Supplier payment exceeds") ||
      error.message.startsWith("Choose a bank account")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/suppliers");
  revalidatePath("/finance");
  return { success: `Supplier payment of ${amount.toFixed(2)} recorded.${accountingWarning}` };
}

export async function getSupplierStatementAction(input: { supplierId: string; beforeEntryId?: string }): Promise<{
  error?: string;
  supplier?: { id: string; name: string; currencyCode: string };
  openingBalance?: string;
  hasMore?: boolean;
  nextCursor?: string | null;
  entries?: { id: string; type: SupplierLedgerEntryType; reference: string; description: string; amount: string; createdAt: string }[];
}> {
  const user = await requirePermission("view_suppliers");
  const parsed = z.object({ supplierId: z.uuid(), beforeEntryId: z.uuid().optional() }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid supplier." };
  const prisma = getPrisma();
  const supplier = await prisma.supplier.findFirst({
    where: { id: parsed.data.supplierId, organizationId: user.organizationId },
    select: { id: true, name: true, currencyCode: true },
  });
  if (!supplier) return { error: "Supplier not found." };
  const branchScope = user.scopeAllBranches
    ? {}
    : { AND: [{ OR: [{ branchId: { in: user.branchIds } }, { branchId: null, type: "OPENING_BALANCE" as const }] }] };
  let cursor: { id: string; createdAt: Date } | null = null;
  if (parsed.data.beforeEntryId) {
    cursor = await prisma.supplierLedgerEntry.findFirst({
      where: { id: parsed.data.beforeEntryId, supplierId: supplier.id, organizationId: user.organizationId, ...branchScope },
      select: { id: true, createdAt: true },
    });
    if (!cursor) return { error: "Statement position is no longer available. Reload the statement." };
  }
  const beforeCursor = cursor
    ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }
    : {};
  const entries = await prisma.supplierLedgerEntry.findMany({
    where: { supplierId: supplier.id, organizationId: user.organizationId, ...branchScope, ...beforeCursor },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 101,
    select: { id: true, type: true, reference: true, description: true, amount: true, createdAt: true },
  });
  const hasMore = entries.length > 100;
  const page = entries.slice(0, 100);
  const oldest = page[page.length - 1];
  const opening = oldest
    ? await prisma.supplierLedgerEntry.aggregate({
      where: {
        supplierId: supplier.id,
        organizationId: user.organizationId,
        ...branchScope,
        OR: [{ createdAt: { lt: oldest.createdAt } }, { createdAt: oldest.createdAt, id: { lt: oldest.id } }],
      },
      _sum: { amount: true },
    })
    : { _sum: { amount: null } };
  return {
    supplier: { id: supplier.id, name: supplier.name, currencyCode: supplier.currencyCode },
    openingBalance: (opening._sum.amount ?? new Prisma.Decimal(0)).toString(),
    hasMore,
    nextCursor: hasMore ? oldest?.id ?? null : null,
    entries: page.reverse().map((entry) => ({
      id: entry.id,
      type: entry.type,
      reference: entry.reference,
      description: entry.description,
      amount: entry.amount.toString(),
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}
