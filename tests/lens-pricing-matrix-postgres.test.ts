import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { loadActiveLensPricingRules } from "../lib/lens-pricing-matrices";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const isNamedTestDatabase = Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.toLowerCase().includes("test"));

test("PostgreSQL keeps published matrix versions and order price snapshots immutable", {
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
    order: randomUUID(),
    matrix: randomUUID(),
    firstVersion: randomUUID(),
    secondVersion: randomUUID(),
  };
  let connected = false;
  try {
    await prisma.$connect();
    connected = true;
    await prisma.organization.create({ data: { id: ids.organization, name: `Lens matrix test ${suffix}`, code: `LM-${suffix}` } });
    await prisma.legalEntity.create({ data: { id: ids.entity, organizationId: ids.organization, name: `Lens matrix test ${suffix}` } });
    await prisma.branch.create({
      data: { id: ids.branch, organizationId: ids.organization, entityId: ids.entity, code: `LM-${suffix}`, name: "Lens matrix test", city: "Test" },
    });
    await prisma.user.create({
      data: { id: ids.user, organizationId: ids.organization, email: `${suffix}@example.invalid`, passwordHash: "test-only", fullName: "Lens matrix test" },
    });
    await prisma.customer.create({
      data: { id: ids.customer, organizationId: ids.organization, customerNumber: `LM-${suffix}`, fullName: "Lens matrix test", phone: suffix.slice(0, 12) },
    });
    const firstFrom = new Date(Date.now() - 60_000);
    const secondFrom = new Date(Date.now() + 1_000);
    await prisma.lensPricingMatrix.create({
      data: {
        id: ids.matrix,
        organizationId: ids.organization,
        scopeKey: "GLOBAL",
        name: "Global test matrix",
      },
    });
    await prisma.lensPricingMatrixVersion.create({
      data: {
        id: ids.firstVersion,
        matrixId: ids.matrix,
        version: 1,
        status: "PUBLISHED",
        currencyCode: "MAD",
        effectiveFrom: firstFrom,
        publishedAt: firstFrom,
        rules: {
          create: {
            organizationId: ids.organization,
            category: "BASE_TYPE",
            code: "SINGLE_VISION",
            label: "Single vision",
            costAmount: new Prisma.Decimal("100"),
            sellingAmount: new Prisma.Decimal("250"),
          },
        },
      },
    });
    await prisma.opticalOrder.create({
      data: {
        id: ids.order,
        organizationId: ids.organization,
        branchId: ids.branch,
        customerId: ids.customer,
        createdById: ids.user,
        number: `LM-${suffix}`,
        total: new Prisma.Decimal("250"),
      },
    });
    await prisma.lensOrderPricingSnapshot.create({
      data: {
        organizationId: ids.organization,
        opticalOrderId: ids.order,
        currencyCode: "MAD",
        createdById: ids.user,
        snapshot: {
          appliedVersions: [{ matrixId: ids.matrix, versionId: ids.firstVersion, version: 1 }],
          breakdown: { selling: "250.00", cost: "100.00" },
        },
      },
    });

    await prisma.lensPricingMatrixVersion.update({
      where: { id: ids.firstVersion },
      data: { effectiveTo: secondFrom },
    });
    await prisma.lensPricingMatrixVersion.create({
      data: {
        id: ids.secondVersion,
        matrixId: ids.matrix,
        version: 2,
        status: "PUBLISHED",
        currencyCode: "MAD",
        effectiveFrom: secondFrom,
        publishedAt: secondFrom,
        rules: {
          create: {
            organizationId: ids.organization,
            category: "BASE_TYPE",
            code: "SINGLE_VISION",
            label: "Single vision",
            costAmount: new Prisma.Decimal("120"),
            sellingAmount: new Prisma.Decimal("300"),
          },
        },
      },
    });

    const beforeChange = await loadActiveLensPricingRules(prisma, ids.organization, new Date(secondFrom.getTime() - 1));
    const afterChange = await loadActiveLensPricingRules(prisma, ids.organization, new Date(secondFrom.getTime() + 1));
    assert.equal(beforeChange[0]?.sellingAmount.toString(), "250");
    assert.equal(beforeChange[0]?.versionId, ids.firstVersion);
    assert.equal(afterChange[0]?.sellingAmount.toString(), "300");
    assert.equal(afterChange[0]?.versionId, ids.secondVersion);
    const snapshot = await prisma.lensOrderPricingSnapshot.findUniqueOrThrow({ where: { opticalOrderId: ids.order } });
    assert.match(JSON.stringify(snapshot.snapshot), new RegExp(ids.firstVersion));
    assert.doesNotMatch(JSON.stringify(snapshot.snapshot), new RegExp(ids.secondVersion));
  } finally {
    if (connected) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.lensOrderPricingSnapshot.deleteMany({ where: { opticalOrderId: ids.order } });
          await tx.opticalOrder.deleteMany({ where: { id: ids.order } });
          await tx.lensPricingRule.deleteMany({ where: { organizationId: ids.organization } });
          await tx.lensPricingMatrixVersion.deleteMany({ where: { matrixId: ids.matrix } });
          await tx.lensPricingMatrix.deleteMany({ where: { id: ids.matrix } });
          await tx.customer.deleteMany({ where: { id: ids.customer } });
          await tx.user.deleteMany({ where: { id: ids.user } });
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
