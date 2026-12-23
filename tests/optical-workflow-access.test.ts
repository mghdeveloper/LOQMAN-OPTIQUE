import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  canActOnOpticalWorkflowStage,
  canViewOpticalWorkflowDocuments,
  employeeAssignedWorkflowStageWhere,
  findAccessibleOpticalWorkflowDocument,
  findAccessibleOpticalWorkflowStage,
} from "../lib/optical-workflow-access";
import { reserveOrderInventory } from "../lib/lens-reservations";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const isNamedTestDatabase = Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.toLowerCase().includes("test"));

function legacyWorkflowBackfillStatements(orderId: string) {
  const migration = readFileSync(new URL("../prisma/migrations/20270122210000_optical_workflow_templates_documents/migration.sql", import.meta.url), "utf8");
  const stagesStart = migration.indexOf("WITH legacy_orders AS (");
  const eventsStart = migration.indexOf('INSERT INTO "OpticalOrderWorkflowEvent" (', stagesStart);
  const stagesEnd = eventsStart > stagesStart ? eventsStart : -1;
  const eventsEnd = migration.indexOf("\n);", eventsStart);
  if (stagesStart < 0 || stagesEnd < 0 || eventsEnd < 0) throw new Error("Could not locate workflow backfill SQL in the migration.");
  const stages = migration.slice(stagesStart, stagesEnd).trim();
  const events = migration.slice(eventsStart, eventsEnd + 3);
  const scopedStages = stages.replace(
    `WHERE order_record."status" <> 'CANCELLED'`,
    `WHERE order_record."id" = '${orderId}' AND order_record."status" <> 'CANCELLED'`,
  );
  const scopedEvents = events.replace(
    "WHERE NOT EXISTS (",
    `WHERE stage."orderId" = '${orderId}' AND NOT EXISTS (`,
  );
  if (scopedStages === stages || scopedEvents === events) throw new Error("Could not scope workflow backfill SQL to the legacy test order.");
  return { stages: scopedStages, events: scopedEvents };
}

test("optical document permission accepts authorized roles and permissions only", () => {
  assert.equal(canViewOpticalWorkflowDocuments({ roles: [], permissions: new Set() }), false);
  assert.equal(canViewOpticalWorkflowDocuments({ roles: [], permissions: new Set(["view_optical_workflow"]) }), true);
  assert.equal(canViewOpticalWorkflowDocuments({ roles: [], permissions: new Set(["manage_optical_workflow"]) }), true);
  assert.equal(canViewOpticalWorkflowDocuments({ roles: ["Super Administrator"], permissions: new Set() }), true);
});

test("workspace stage access is bounded to the linked employee, order, and relevant workflow step", () => {
  assert.deepEqual(employeeAssignedWorkflowStageWhere({
    orderId: "order-id",
    employeeId: "employee-id",
    stageId: "stage-id",
  }), {
    orderId: "order-id",
    assignedEmployeeId: "employee-id",
    id: "stage-id",
  });
  assert.deepEqual(employeeAssignedWorkflowStageWhere({
    orderId: "order-id",
    employeeId: "employee-id",
    stageCodes: ["ASSEMBLY", "FINAL_QUALITY_CONTROL"],
  }), {
    orderId: "order-id",
    assignedEmployeeId: "employee-id",
    code: { in: ["ASSEMBLY", "FINAL_QUALITY_CONTROL"] },
  });
});

test("workflow employees can act only on their assigned stage while authorized supervisors can override", () => {
  const base = {
    userId: "employee-user",
    employeeId: "employee-id",
    assignedEmployeeId: "other-employee-id",
    branchManagerUserId: "manager-user",
    isSupervisor: false,
    workspaceOnly: false,
  };
  assert.equal(canActOnOpticalWorkflowStage(base), false);
  assert.equal(canActOnOpticalWorkflowStage({ ...base, assignedEmployeeId: "employee-id" }), true);
  assert.equal(canActOnOpticalWorkflowStage({ ...base, employeeId: null }), false);
  assert.equal(canActOnOpticalWorkflowStage({ ...base, isSupervisor: true }), true);
  assert.equal(canActOnOpticalWorkflowStage({ ...base, userId: "manager-user" }), true);
  assert.equal(canActOnOpticalWorkflowStage({ ...base, isSupervisor: true, workspaceOnly: true }), false);
});

test("PostgreSQL scopes optical documents by organization and branch and serializes open frame requests", {
  skip: !isNamedTestDatabase,
}, async () => {
  if (!testDatabaseUrl) return;
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabaseUrl }) });
  const suffix = randomUUID();
  const ids = {
    organization: randomUUID(),
    entity: randomUUID(),
    branch: randomUUID(),
    otherBranch: randomUUID(),
    user: randomUUID(),
    category: randomUUID(),
    product: randomUUID(),
    warehouse: randomUUID(),
    supplier: randomUUID(),
    customer: randomUUID(),
    order: randomUUID(),
    legacyOrder: randomUUID(),
    stage: randomUUID(),
  };
  let connected = false;
  try {
    await prisma.$connect();
    connected = true;
    await prisma.organization.create({ data: { id: ids.organization, name: `Optical workflow test ${suffix}`, code: `OW-${suffix}` } });
    await prisma.legalEntity.create({ data: { id: ids.entity, organizationId: ids.organization, name: `Optical workflow test ${suffix}` } });
    await prisma.branch.createMany({
      data: [
        { id: ids.branch, organizationId: ids.organization, entityId: ids.entity, code: `OW-${suffix}`, name: "Workflow test", city: "Test" },
        { id: ids.otherBranch, organizationId: ids.organization, entityId: ids.entity, code: `OX-${suffix}`, name: "Other workflow branch", city: "Test" },
      ],
    });
    await prisma.warehouse.create({
      data: { id: ids.warehouse, branchId: ids.branch, code: `OW-${suffix}`, name: "Workflow test warehouse" },
    });
    await prisma.user.create({
      data: { id: ids.user, organizationId: ids.organization, email: `${suffix}@example.invalid`, passwordHash: "test-only", fullName: "Workflow test" },
    });
    await prisma.productCategory.create({ data: { id: ids.category, organizationId: ids.organization, name: `Workflow test ${suffix}` } });
    await prisma.product.create({
      data: {
        id: ids.product,
        organizationId: ids.organization,
        sku: `OW-${suffix}`,
        name: "Workflow test frame",
        productType: "OPTICAL_FRAME",
        inventoryTracked: true,
        categoryId: ids.category,
        purchaseCost: new Prisma.Decimal("20.00"),
        retailPrice: new Prisma.Decimal("40.00"),
      },
    });
    await prisma.inventoryBalance.create({
      data: {
        branchId: ids.branch,
        productId: ids.product,
        warehouseId: ids.warehouse,
        onHand: 1,
        currentCost: new Prisma.Decimal("20.00"),
      },
    });
    await prisma.supplier.create({ data: { id: ids.supplier, organizationId: ids.organization, name: `Workflow supplier ${suffix}` } });
    await prisma.customer.create({
      data: { id: ids.customer, organizationId: ids.organization, customerNumber: `OW-${suffix}`, fullName: "Workflow test customer", phone: suffix.slice(0, 12) },
    });
    await prisma.opticalOrder.create({
      data: {
        id: ids.order,
        organizationId: ids.organization,
        branchId: ids.branch,
        customerId: ids.customer,
        createdById: ids.user,
        number: `OW-${suffix}`,
        total: new Prisma.Decimal("0.00"),
      },
    });
    await prisma.opticalOrderWorkflowStage.create({
      data: {
        id: ids.stage,
        organizationId: ids.organization,
        branchId: ids.branch,
        orderId: ids.order,
        code: "FRAME_REQUEST",
        label: "Frame request",
        sequence: 10,
        status: "READY",
      },
    });
    await prisma.opticalOrder.create({
      data: {
        id: ids.legacyOrder,
        organizationId: ids.organization,
        branchId: ids.branch,
        customerId: ids.customer,
        createdById: ids.user,
        number: `OL-${suffix}`,
        status: "READY",
        total: new Prisma.Decimal("40.00"),
      },
    });
    const backfillSql = legacyWorkflowBackfillStatements(ids.legacyOrder);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(backfillSql.stages);
      await tx.$executeRawUnsafe(backfillSql.events);
    });
    const legacyStages = await prisma.opticalOrderWorkflowStage.findMany({
      where: { orderId: ids.legacyOrder },
      select: { code: true, status: true },
    });
    const legacyStageStatus = new Map(legacyStages.map((stage) => [stage.code, stage.status]));
    assert.equal(legacyStageStatus.get("ORDER_REGISTRATION"), "COMPLETED");
    assert.equal(legacyStageStatus.get("ASSEMBLY"), "COMPLETED");
    assert.equal(legacyStageStatus.get("CUSTOMER_NOTIFICATION"), "READY");
    assert.equal(legacyStageStatus.get("DELIVERED"), "BLOCKED");
    assert.equal(await prisma.opticalOrderWorkflowEvent.count({
      where: { orderId: ids.legacyOrder, action: "LEGACY_STATUS_IMPORTED" },
    }), legacyStages.length);
    const document = await prisma.opticalWorkflowDocument.create({
      data: {
        organizationId: ids.organization,
        branchId: ids.branch,
        orderId: ids.order,
        documentKey: "FRAME_INSPECTION",
        category: "FRAME",
        originalName: "inspection.pdf",
        storageKey: `${randomUUID()}.pdf`,
        mediaType: "application/pdf",
        byteSize: 5,
        sha256: "a".repeat(64),
        uploadedById: ids.user,
      },
    });

    assert.ok(await findAccessibleOpticalWorkflowDocument(prisma, {
      id: document.id,
      organizationId: ids.organization,
      scopeAllBranches: false,
      branchIds: [ids.branch],
    }));
    assert.equal(await findAccessibleOpticalWorkflowDocument(prisma, {
      id: document.id,
      organizationId: ids.organization,
      scopeAllBranches: false,
      branchIds: [ids.otherBranch],
    }), null);
    assert.equal(await findAccessibleOpticalWorkflowDocument(prisma, {
      id: document.id,
      organizationId: randomUUID(),
      scopeAllBranches: true,
      branchIds: [],
    }), null);
    assert.ok(await findAccessibleOpticalWorkflowStage(prisma, {
      id: ids.stage,
      organizationId: ids.organization,
      scopeAllBranches: false,
      branchIds: [ids.branch],
    }));
    assert.equal(await findAccessibleOpticalWorkflowStage(prisma, {
      id: ids.stage,
      organizationId: ids.organization,
      scopeAllBranches: false,
      branchIds: [ids.otherBranch],
    }), null);

    const startStage = () => prisma.$transaction(async (tx) => {
      const current = await findAccessibleOpticalWorkflowStage(tx, {
        id: ids.stage,
        organizationId: ids.organization,
        scopeAllBranches: false,
        branchIds: [ids.branch],
      });
      if (!current || current.status !== "READY") return 0;
      return (await tx.opticalOrderWorkflowStage.updateMany({
        where: { id: ids.stage, status: "READY" },
        data: { status: "IN_PROGRESS", startedAt: new Date() },
      })).count;
    }, { isolationLevel: "Serializable" });
    const stageTransitions = await Promise.allSettled([startStage(), startStage()]);
    assert.equal(stageTransitions.filter((result) => result.status === "fulfilled" && result.value === 1).length, 1);
    assert.ok(stageTransitions.filter((result) => result.status === "rejected").every((result) =>
      result.reason instanceof Prisma.PrismaClientKnownRequestError && result.reason.code === "P2034"
    ));
    assert.equal((await prisma.opticalOrderWorkflowStage.findUniqueOrThrow({ where: { id: ids.stage } })).status, "IN_PROGRESS");

    const reserveFrame = () => prisma.$transaction((tx) => reserveOrderInventory(tx, {
      organizationId: ids.organization,
      opticalOrderId: ids.order,
      branchId: ids.branch,
      productId: ids.product,
      variantId: null,
      quantity: 1,
      actorId: ids.user,
      expectedUnitCost: new Prisma.Decimal("20.00"),
    }), { isolationLevel: "Serializable" });
    const concurrentReservations = await Promise.allSettled([reserveFrame(), reserveFrame()]);
    assert.equal(concurrentReservations.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(concurrentReservations.filter((result) => result.status === "rejected").length, 1);
    assert.equal((await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: ids.product } })).reserved, 1);
    assert.equal(await prisma.opticalOrderStockReservation.count({ where: { opticalOrderId: ids.order } }), 1);
    const unavailableFrame = await prisma.$transaction((tx) => reserveOrderInventory(tx, {
      organizationId: ids.organization,
      opticalOrderId: ids.order,
      branchId: ids.branch,
      productId: ids.product,
      variantId: null,
      quantity: 1,
      actorId: ids.user,
      expectedUnitCost: new Prisma.Decimal("20.00"),
      skipIfInsufficient: true,
    }), { isolationLevel: "Serializable" });
    assert.equal(unavailableFrame.length, 0);

    const createRequest = () => prisma.$transaction((tx) => tx.opticalFrameProcurementRequest.create({
      data: {
        organizationId: ids.organization,
        branchId: ids.branch,
        opticalOrderId: ids.order,
        productId: ids.product,
        supplierId: ids.supplier,
        quantity: 1,
        supplierUnitCost: new Prisma.Decimal("20.00"),
        exchangeRate: new Prisma.Decimal("1.00000000"),
        createdById: ids.user,
      },
    }), { isolationLevel: "Serializable" });
    const concurrentRequests = await Promise.allSettled([createRequest(), createRequest()]);
    assert.equal(concurrentRequests.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(concurrentRequests.filter((result) => result.status === "rejected").length, 1);
    assert.ok(concurrentRequests.filter((result) => result.status === "rejected").every((result) =>
      result.reason instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(result.reason.code)
    ));
    const activeRequest = await prisma.opticalFrameProcurementRequest.findFirstOrThrow({ where: { opticalOrderId: ids.order } });
    await prisma.opticalFrameProcurementRequest.update({ where: { id: activeRequest.id }, data: { status: "REJECTED" } });
    const replacement = await prisma.opticalFrameProcurementRequest.create({
      data: {
        organizationId: ids.organization,
        branchId: ids.branch,
        opticalOrderId: ids.order,
        productId: ids.product,
        supplierId: ids.supplier,
        quantity: 1,
        supplierUnitCost: new Prisma.Decimal("20.00"),
        exchangeRate: new Prisma.Decimal("1.00000000"),
        createdById: ids.user,
      },
    });
    await prisma.opticalFrameProcurementRequest.update({
      where: { id: replacement.id },
      data: { status: "ORDERED" },
    });
    await prisma.opticalFrameProcurementRequest.update({
      where: { id: replacement.id },
      data: { status: "RECEIVED", receivedAt: new Date() },
    });
    assert.equal((await prisma.opticalFrameProcurementRequest.findUniqueOrThrow({ where: { id: replacement.id } })).status, "RECEIVED");
  } finally {
    if (connected) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.opticalOrderStockReservation.deleteMany({ where: { opticalOrderId: ids.order } });
          await tx.opticalFrameProcurementRequest.deleteMany({ where: { opticalOrderId: ids.order } });
          await tx.opticalOrderWorkflowEvent.deleteMany({ where: { orderId: { in: [ids.order, ids.legacyOrder] } } });
          await tx.opticalWorkflowDocument.deleteMany({ where: { orderId: ids.order } });
          await tx.opticalOrderWorkflowStage.deleteMany({ where: { orderId: { in: [ids.order, ids.legacyOrder] } } });
          await tx.opticalOrder.deleteMany({ where: { id: { in: [ids.order, ids.legacyOrder] } } });
          await tx.inventoryBalance.deleteMany({ where: { productId: ids.product } });
          await tx.warehouse.deleteMany({ where: { id: ids.warehouse } });
          await tx.customer.deleteMany({ where: { id: ids.customer } });
          await tx.supplier.deleteMany({ where: { id: ids.supplier } });
          await tx.product.deleteMany({ where: { id: ids.product } });
          await tx.productCategory.deleteMany({ where: { id: ids.category } });
          await tx.user.deleteMany({ where: { id: ids.user } });
          await tx.branch.deleteMany({ where: { id: { in: [ids.branch, ids.otherBranch] } } });
          await tx.legalEntity.deleteMany({ where: { id: ids.entity } });
          await tx.organization.deleteMany({ where: { id: ids.organization } });
        }, { timeout: 15000 });
      } finally {
        await prisma.$disconnect();
      }
    }
  }
});
