import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const isNamedTestDatabase = Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.toLowerCase().includes("test"));

test("PostgreSQL persists lab timers, workstations, custody and optical tasks", {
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
    employee: randomUUID(),
    customer: randomUUID(),
    order: randomUUID(),
    job: randomUUID(),
    workstation: randomUUID(),
  };
  let connected = false;
  try {
    await prisma.$connect();
    connected = true;
    await prisma.organization.create({ data: { id: ids.organization, name: `Optical operations ${suffix}`, code: `OO-${suffix}` } });
    await prisma.legalEntity.create({ data: { id: ids.entity, organizationId: ids.organization, name: `Optical operations ${suffix}` } });
    await prisma.branch.create({ data: { id: ids.branch, organizationId: ids.organization, entityId: ids.entity, code: `OO-${suffix}`, name: "Optical operations", city: "Test" } });
    await prisma.user.create({ data: { id: ids.user, organizationId: ids.organization, email: `${suffix}@example.invalid`, passwordHash: "test-only", fullName: "Operations user" } });
    await prisma.employee.create({ data: { id: ids.employee, userId: ids.user, branchId: ids.branch, employeeNumber: `OE-${suffix}`, fullName: "Operations employee", position: "Laboratory", joiningDate: new Date("2026-01-01T00:00:00.000Z") } });
    await prisma.customer.create({ data: { id: ids.customer, organizationId: ids.organization, customerNumber: `OC-${suffix}`, fullName: "Operations customer", phone: "0000000000", registeredBranchId: ids.branch } });
    await prisma.opticalOrder.create({ data: { id: ids.order, organizationId: ids.organization, branchId: ids.branch, customerId: ids.customer, createdById: ids.user, number: `ORD-OO-${suffix}`, total: new Prisma.Decimal("100.00") } });
    await prisma.labJob.create({ data: { id: ids.job, organizationId: ids.organization, branchId: ids.branch, customerId: ids.customer, orderId: ids.order, createdById: ids.user, number: `LAB-OO-${suffix}`, cost: new Prisma.Decimal("20.00") } });
    const workstation = await prisma.labWorkstation.create({ data: { id: ids.workstation, organizationId: ids.organization, branchId: ids.branch, name: "Edging workstation", code: `EDGE-${suffix.slice(0, 8)}` } });
    const timer = await prisma.labTimerEntry.create({ data: { organizationId: ids.organization, branchId: ids.branch, labJobId: ids.job, workstationId: workstation.id, employeeId: ids.employee, startedAt: new Date("2026-01-01T10:00:00.000Z"), elapsedSeconds: 0 } });
    await prisma.labTimerEntry.update({ where: { id: timer.id }, data: { status: "STOPPED", stoppedAt: new Date("2026-01-01T10:30:00.000Z"), elapsedSeconds: 1800 } });
    await prisma.opticalCustodyEvent.create({ data: { organizationId: ids.organization, branchId: ids.branch, orderId: ids.order, actorId: ids.user, eventType: "BRANCH_RECEIVED", status: "CONFIRMED", receivedByName: "Branch receiver", identityRef: "TEST-ID" } });
    const task = await prisma.opticalTask.create({ data: { organizationId: ids.organization, branchId: ids.branch, assigneeId: ids.employee, creatorId: ids.user, orderId: ids.order, labJobId: ids.job, title: "Complete frame edging", type: "LAB", priority: "HIGH", dueAt: new Date("2026-01-02T12:00:00.000Z") } });

    const persistedTimer = await prisma.labTimerEntry.findUniqueOrThrow({ where: { id: timer.id } });
    const custodyCount = await prisma.opticalCustodyEvent.count({ where: { orderId: ids.order } });
    const persistedTask = await prisma.opticalTask.findUniqueOrThrow({ where: { id: task.id } });
    assert.equal(persistedTimer.elapsedSeconds, 1800);
    assert.equal(persistedTimer.status, "STOPPED");
    assert.equal(custodyCount, 1);
    assert.equal(persistedTask.assigneeId, ids.employee);
  } finally {
    if (connected) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.opticalTask.deleteMany({ where: { organizationId: ids.organization } });
          await tx.opticalCustodyEvent.deleteMany({ where: { organizationId: ids.organization } });
          await tx.labTimerEntry.deleteMany({ where: { organizationId: ids.organization } });
          await tx.labWorkstation.deleteMany({ where: { organizationId: ids.organization } });
          await tx.labJob.deleteMany({ where: { organizationId: ids.organization } });
          await tx.opticalOrder.deleteMany({ where: { organizationId: ids.organization } });
          await tx.customer.deleteMany({ where: { organizationId: ids.organization } });
          await tx.employee.deleteMany({ where: { id: ids.employee } });
          await tx.user.deleteMany({ where: { organizationId: ids.organization } });
          await tx.branch.deleteMany({ where: { organizationId: ids.organization } });
          await tx.legalEntity.deleteMany({ where: { organizationId: ids.organization } });
          await tx.organization.deleteMany({ where: { id: ids.organization } });
        }, { timeout: 15000 });
      } finally {
        await prisma.$disconnect();
      }
    }
  }
});
