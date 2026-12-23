import { Prisma } from "@prisma/client";

export async function reserveOrderInventory(tx: Prisma.TransactionClient, input: {
  organizationId: string;
  opticalOrderId: string;
  branchId: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  actorId: string;
  eye?: "RIGHT" | "LEFT" | "PAIR";
  expectedUnitCost: Prisma.Decimal;
  skipIfInsufficient?: boolean;
}) {
  const balances = await tx.inventoryBalance.findMany({
    where: {
      branchId: input.branchId,
      productId: input.productId,
      variantId: input.variantId,
      warehouse: { status: "ACTIVE" },
    },
    include: { batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } } },
    orderBy: { warehouseId: "asc" },
  });
  const availableQuantity = (balance: (typeof balances)[number]) => {
    const tracked = balance.batches.reduce((sum, batch) => sum + batch.quantityRemaining, 0);
    if (tracked > balance.onHand) throw new Error("Tracked lot quantities exceed the recorded stock balance.");
    const saleable = Math.max(0, balance.onHand - tracked) + balance.batches
      .filter((batch) => !batch.expiryDate || batch.expiryDate > new Date(new Date().toISOString().slice(0, 10)))
      .reduce((sum, batch) => sum + batch.quantityRemaining, 0);
    return Math.max(0, Math.min(balance.onHand - balance.reserved, saleable - balance.reserved));
  };
  if (input.skipIfInsufficient && balances.reduce((sum, balance) => sum + availableQuantity(balance), 0) < input.quantity) {
    return [];
  }
  let remaining = input.quantity;
  const costAllocations: { quantity: number; unitCost: Prisma.Decimal }[] = [];
  for (const balance of balances) {
    if (!remaining) break;
    const available = availableQuantity(balance);
    const quantity = Math.min(available, remaining);
    if (!quantity) continue;
    const changed = await tx.inventoryBalance.updateMany({
      where: {
        id: balance.id,
        version: balance.version,
        onHand: { gte: quantity },
        reserved: { lte: balance.onHand - quantity },
      },
      data: { reserved: { increment: quantity }, version: { increment: 1 } },
    });
    if (changed.count !== 1) throw new Error("Stock changed while reserving optical order items. Refresh and retry.");
    const unitCostSnapshot = balance.currentCost.greaterThan(0) ? balance.currentCost : input.expectedUnitCost;
    if (input.eye) {
      if (!input.variantId) throw new Error("Lens stock reservations require a specific lens variant.");
      await tx.lensReservation.create({
        data: {
          organizationId: input.organizationId,
          opticalOrderId: input.opticalOrderId,
          inventoryBalanceId: balance.id,
          productId: input.productId,
          variantId: input.variantId,
          eye: input.eye,
          quantity,
          unitCostSnapshot,
          createdById: input.actorId,
        },
      });
    } else {
      await tx.opticalOrderStockReservation.create({
        data: {
          organizationId: input.organizationId,
          opticalOrderId: input.opticalOrderId,
          inventoryBalanceId: balance.id,
          productId: input.productId,
          variantId: input.variantId,
          quantity,
          unitCostSnapshot,
          createdById: input.actorId,
        },
      });
    }
    costAllocations.push({ quantity, unitCost: unitCostSnapshot });
    remaining -= quantity;
  }
  if (remaining > 0) throw new Error(`Not enough unreserved, unexpired stock for ${input.variantId ?? input.productId}.`);
  return costAllocations;
}
