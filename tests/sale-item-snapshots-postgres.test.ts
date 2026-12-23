import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const isNamedTestDatabase = Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.toLowerCase().includes("test"));

test("PostgreSQL preserves custom invoice line snapshots without a catalog product", {
  skip: !isNamedTestDatabase,
}, async () => {
  if (!testDatabaseUrl) return;
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabaseUrl }) });
  const suffix = randomUUID();
  const ids = { organization: randomUUID(), entity: randomUUID(), branch: randomUUID(), sale: randomUUID() };
  let connected = false;
  try {
    await prisma.$connect();
    connected = true;
    await prisma.organization.create({
      data: { id: ids.organization, name: `Invoice snapshot test ${suffix}`, code: `IS-${suffix}` },
    });
    await prisma.legalEntity.create({
      data: { id: ids.entity, organizationId: ids.organization, name: `Invoice snapshot test ${suffix}` },
    });
    await prisma.branch.create({
      data: {
        id: ids.branch,
        organizationId: ids.organization,
        entityId: ids.entity,
        code: `IS-${suffix}`,
        name: "Invoice snapshot test",
        city: "Test",
      },
    });
    const sale = await prisma.sale.create({
      data: {
        id: ids.sale,
        organizationId: ids.organization,
        branchId: ids.branch,
        number: `IS-${suffix}`,
        idempotencyKey: randomUUID(),
        subtotal: new Prisma.Decimal("75.00"),
        tax: new Prisma.Decimal("0.00"),
        total: new Prisma.Decimal("75.00"),
        items: {
          create: {
            productId: null,
            quantity: 1,
            unitPrice: new Prisma.Decimal("75.00"),
            taxAmount: new Prisma.Decimal("0.00"),
            descriptionSnapshot: "Custom lens fitting service",
            skuSnapshot: null,
          },
        },
      },
      include: { items: { include: { product: true } } },
    });

    assert.equal(sale.items[0].product, null);
    assert.equal(sale.items[0].descriptionSnapshot, "Custom lens fitting service");
    assert.equal(sale.items[0].skuSnapshot, null);
  } finally {
    if (connected) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.sale.deleteMany({ where: { id: ids.sale } });
          await tx.branch.deleteMany({ where: { id: ids.branch } });
          await tx.legalEntity.deleteMany({ where: { id: ids.entity } });
          await tx.organization.deleteMany({ where: { id: ids.organization } });
        }, { timeout: 15000 });
      } finally {
        await prisma.$disconnect();
      }
    }
  }
});
