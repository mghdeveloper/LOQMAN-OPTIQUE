import "server-only";

import { InventoryMovementType, Prisma } from "@prisma/client";

type BatchCandidate = {
  id: string;
  lotNumber: string;
  expiryDate: Date | null;
  quantityRemaining: number;
  unitCost: Prisma.Decimal;
  version: number;
};

const isExpired = (expiryDate: Date | null) => expiryDate !== null && expiryDate <= new Date(new Date().toISOString().slice(0, 10));

export function summarizeSaleableBatchStock(
  balance: { onHand: number; reserved: number },
  batches: { expiryDate: Date | null; quantityRemaining: number }[],
) {
  const trackedQuantity = batches.reduce((sum, batch) => sum + batch.quantityRemaining, 0);
  if (trackedQuantity > balance.onHand) throw new Error("Tracked lot quantities exceed the recorded stock balance.");
  const untrackedQuantity = balance.onHand - trackedQuantity;
  const saleableQuantity = untrackedQuantity + batches
    .filter((batch) => !isExpired(batch.expiryDate))
    .reduce((sum, batch) => sum + batch.quantityRemaining, 0);
  return {
    untrackedQuantity,
    saleableQuantity,
    availableQuantity: Math.max(0, Math.min(balance.onHand - balance.reserved, saleableQuantity - balance.reserved)),
  };
}

export async function loadSaleableBatchStock(
  tx: Prisma.TransactionClient,
  balance: { id: string; onHand: number; reserved: number },
) {
  const batches = await tx.inventoryBatch.findMany({
    where: { inventoryBalanceId: balance.id, status: "ACTIVE", quantityRemaining: { gt: 0 } },
    orderBy: [{ expiryDate: "asc" }, { receivedAt: "asc" }],
    select: { id: true, lotNumber: true, expiryDate: true, quantityRemaining: true, unitCost: true, version: true },
  });
  return { batches, ...summarizeSaleableBatchStock(balance, batches) };
}

export async function decrementInventoryWithBatches(
  tx: Prisma.TransactionClient,
  input: {
    balance: { id: string; onHand: number; reserved: number; version: number; currentCost?: Prisma.Decimal };
    quantity: number;
    type: InventoryMovementType;
    reason: string;
    reference: string;
    actorId: string;
    batches?: BatchCandidate[];
    untrackedQuantity?: number;
  },
) {
  const { balance, quantity } = input;
  const loaded = input.batches ? { batches: input.batches, untrackedQuantity: input.untrackedQuantity ?? 0 } : await loadSaleableBatchStock(tx, balance);
  const batches = loaded.batches;
  const untrackedQuantity = loaded.untrackedQuantity;
  const saleableBatches = batches.filter((batch) => !isExpired(batch.expiryDate));
  const saleableQuantity = untrackedQuantity + saleableBatches.reduce((sum, batch) => sum + batch.quantityRemaining, 0);
  if (quantity > balance.onHand - balance.reserved || quantity > saleableQuantity - balance.reserved) {
    throw new Error("Not enough unreserved, unexpired stock.");
  }

  let remaining = quantity;
  const allocations: { batchId: string; lotNumber: string; expiryDate: Date | null; quantity: number; unitCost: Prisma.Decimal }[] = [];
  for (const batch of saleableBatches) {
    if (!remaining) break;
    const allocated = Math.min(batch.quantityRemaining, remaining);
    if (!allocated) continue;
    const updated = await tx.inventoryBatch.updateMany({
      where: { id: batch.id, version: batch.version, quantityRemaining: { gte: allocated } },
      data: { quantityRemaining: { decrement: allocated }, version: { increment: 1 }, ...(batch.quantityRemaining === allocated ? { status: "INACTIVE" } : {}) },
    });
    if (updated.count !== 1) throw new Error("Batch stock changed during the operation. Refresh and retry.");
    allocations.push({ batchId: batch.id, lotNumber: batch.lotNumber, expiryDate: batch.expiryDate, quantity: allocated, unitCost: batch.unitCost });
    remaining -= allocated;
  }
  const fromUntracked = Math.min(untrackedQuantity, remaining);
  remaining -= fromUntracked;
  if (remaining > 0) throw new Error("Not enough unexpired stock. Review the lot quantities.");

  const updatedBalance = await tx.inventoryBalance.updateMany({
    where: { id: balance.id, version: balance.version, onHand: { gte: quantity } },
    data: { onHand: { decrement: quantity }, version: { increment: 1 } },
  });
  if (updatedBalance.count !== 1) throw new Error("Stock changed during the operation. Refresh and retry.");

  let previous = balance.onHand;
  for (const allocation of allocations) {
    await tx.inventoryMovement.create({
      data: {
        balanceId: balance.id,
        batchId: allocation.batchId,
        quantity: -allocation.quantity,
        previous,
        next: previous - allocation.quantity,
        type: input.type,
        reason: input.reason,
        reference: input.reference,
        actorId: input.actorId,
        unitCost: allocation.unitCost,
        totalCost: allocation.unitCost.mul(allocation.quantity),
      },
    });
    previous -= allocation.quantity;
  }
  if (fromUntracked > 0) {
    const unitCost = input.balance.currentCost ?? new Prisma.Decimal(0);
    await tx.inventoryMovement.create({
      data: {
        balanceId: balance.id,
        quantity: -fromUntracked,
        previous,
        next: previous - fromUntracked,
        type: input.type,
        reason: input.reason,
        reference: input.reference,
        actorId: input.actorId,
        unitCost,
        totalCost: unitCost.mul(fromUntracked),
      },
    });
  }
  return allocations;
}
