import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { reserveOrderInventory } from "../lib/lens-reservations";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const isNamedTestDatabase = Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.toLowerCase().includes("test"));

test("PostgreSQL permits only one concurrent reservation of the final lens and accessory units", {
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
    category: randomUUID(),
    product: randomUUID(),
    variant: randomUUID(),
    accessoryProduct: randomUUID(),
    accessoryVariant: randomUUID(),
    warehouse: randomUUID(),
    customer: randomUUID(),
    orders: [randomUUID(), randomUUID()],
  };
  let connected = false;
  try {
    await prisma.$connect();
    connected = true;
    await prisma.organization.create({ data: { id: ids.organization, name: `Reservation test ${suffix}`, code: `RT-${suffix}` } });
    await prisma.legalEntity.create({ data: { id: ids.entity, organizationId: ids.organization, name: `Reservation test ${suffix}` } });
    await prisma.branch.create({
      data: { id: ids.branch, organizationId: ids.organization, entityId: ids.entity, code: `RT-${suffix}`, name: "Reservation test", city: "Test" },
    });
    await prisma.user.create({
      data: { id: ids.user, organizationId: ids.organization, email: `${suffix}@example.invalid`, passwordHash: "test-only", fullName: "Reservation test" },
    });
    await prisma.productCategory.create({ data: { id: ids.category, organizationId: ids.organization, name: `Reservation test ${suffix}` } });
    await prisma.product.create({
      data: {
        id: ids.product,
        organizationId: ids.organization,
        sku: `RT-${suffix}`,
        name: "Reservation test lens",
        productType: "OPHTHALMIC_LENS",
        categoryId: ids.category,
        purchaseCost: new Prisma.Decimal(20),
        retailPrice: new Prisma.Decimal(40),
      },
    });
    await prisma.productVariant.create({
      data: {
        id: ids.variant,
        productId: ids.product,
        sku: `RT-V-${suffix}`,
        lensEyeSide: "RIGHT",
        sph: new Prisma.Decimal("-2.00"),
        cyl: new Prisma.Decimal("-0.50"),
        axis: 90,
      },
    });
    await prisma.product.create({
      data: {
        id: ids.accessoryProduct,
        organizationId: ids.organization,
        sku: `RT-A-${suffix}`,
        name: "Reservation test accessory",
        productType: "OPTICAL_ACCESSORY",
        inventoryTracked: true,
        categoryId: ids.category,
        purchaseCost: new Prisma.Decimal(5),
        retailPrice: new Prisma.Decimal(10),
      },
    });
    await prisma.productVariant.create({
      data: { id: ids.accessoryVariant, productId: ids.accessoryProduct, sku: `RT-AV-${suffix}` },
    });
    await prisma.warehouse.create({ data: { id: ids.warehouse, branchId: ids.branch, code: `RT-${suffix}`, name: "Reservation test" } });
    await prisma.customer.create({
      data: {
        id: ids.customer,
        organizationId: ids.organization,
        customerNumber: `RT-${suffix}`,
        fullName: "Reservation test",
        phone: suffix.slice(0, 12),
      },
    });
    for (const [index, orderId] of ids.orders.entries()) {
      await prisma.opticalOrder.create({
        data: {
          id: orderId,
          organizationId: ids.organization,
          branchId: ids.branch,
          customerId: ids.customer,
          createdById: ids.user,
          number: `RT-${suffix}-${index}`,
          status: "IN_LABORATORY",
          total: new Prisma.Decimal(40),
        },
      });
    }
    await prisma.inventoryBalance.create({
      data: {
        branchId: ids.branch,
        productId: ids.product,
        variantId: ids.variant,
        warehouseId: ids.warehouse,
        onHand: 1,
        currentCost: new Prisma.Decimal(20),
      },
    });
    await prisma.inventoryBalance.create({
      data: {
        branchId: ids.branch,
        productId: ids.accessoryProduct,
        variantId: ids.accessoryVariant,
        warehouseId: ids.warehouse,
        onHand: 1,
        currentCost: new Prisma.Decimal(5),
      },
    });

    const attempts = await Promise.allSettled(ids.orders.map((opticalOrderId) =>
      prisma.$transaction((tx) => reserveOrderInventory(tx, {
        organizationId: ids.organization,
        opticalOrderId,
        branchId: ids.branch,
        productId: ids.product,
        variantId: ids.variant,
        quantity: 1,
        actorId: ids.user,
        eye: "RIGHT",
        expectedUnitCost: new Prisma.Decimal(20),
      }), { isolationLevel: "Serializable" }),
    ));
    assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    const balance = await prisma.inventoryBalance.findFirstOrThrow({
      where: { branchId: ids.branch, productId: ids.product, variantId: ids.variant, warehouseId: ids.warehouse },
    });
    assert.equal(balance.onHand, 1);
    assert.equal(balance.reserved, 1);
    assert.equal(await prisma.lensReservation.count({ where: { opticalOrderId: { in: ids.orders }, status: "RESERVED" } }), 1);

    const accessoryAttempts = await Promise.allSettled(ids.orders.map((opticalOrderId) =>
      prisma.$transaction((tx) => reserveOrderInventory(tx, {
        organizationId: ids.organization,
        opticalOrderId,
        branchId: ids.branch,
        productId: ids.accessoryProduct,
        variantId: ids.accessoryVariant,
        quantity: 1,
        actorId: ids.user,
        expectedUnitCost: new Prisma.Decimal(5),
      }), { isolationLevel: "Serializable" }),
    ));
    assert.equal(accessoryAttempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    const accessoryBalance = await prisma.inventoryBalance.findFirstOrThrow({
      where: { branchId: ids.branch, productId: ids.accessoryProduct, variantId: ids.accessoryVariant, warehouseId: ids.warehouse },
    });
    assert.equal(accessoryBalance.onHand, 1);
    assert.equal(accessoryBalance.reserved, 1);
    assert.equal(await prisma.opticalOrderStockReservation.count({ where: { opticalOrderId: { in: ids.orders }, status: "RESERVED" } }), 1);
  } finally {
    if (connected) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.lensReservation.deleteMany({ where: { opticalOrderId: { in: ids.orders } } });
          await tx.opticalOrderStockReservation.deleteMany({ where: { opticalOrderId: { in: ids.orders } } });
          await tx.opticalOrder.deleteMany({ where: { id: { in: ids.orders } } });
          await tx.inventoryBalance.deleteMany({ where: { branchId: ids.branch } });
          await tx.productVariant.deleteMany({ where: { id: ids.variant } });
          await tx.productVariant.deleteMany({ where: { id: ids.accessoryVariant } });
          await tx.product.deleteMany({ where: { id: ids.accessoryProduct } });
          await tx.product.deleteMany({ where: { id: ids.product } });
          await tx.productCategory.deleteMany({ where: { id: ids.category } });
          await tx.warehouse.deleteMany({ where: { id: ids.warehouse } });
          await tx.customer.deleteMany({ where: { id: ids.customer } });
          await tx.user.deleteMany({ where: { id: ids.user } });
          await tx.branch.deleteMany({ where: { id: ids.branch } });
          await tx.legalEntity.deleteMany({ where: { id: ids.entity } });
          await tx.organization.deleteMany({ where: { id: ids.organization } });
        });
      } finally {
        await prisma.$disconnect();
      }
    }
  }
});
