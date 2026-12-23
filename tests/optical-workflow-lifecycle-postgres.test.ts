import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { canClaimOpticalWorkflowStage } from "../lib/optical-workflow";
import { canActOnOpticalWorkflowStage } from "../lib/optical-workflow-access";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const isNamedTestDatabase = Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.toLowerCase().includes("test"));

test("PostgreSQL atomically claims role-routed work and transfers custody across branches", {
  skip: !isNamedTestDatabase,
}, async () => {
  if (!testDatabaseUrl) return;
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabaseUrl }) });
  const suffix = randomUUID();
  const ids = {
    organization: randomUUID(),
    entity: randomUUID(),
    sourceBranch: randomUUID(),
    destinationBranch: randomUUID(),
    department: randomUUID(),
    role: randomUUID(),
    claimantOne: randomUUID(),
    claimantTwo: randomUUID(),
    receiver: randomUUID(),
    employeeOne: randomUUID(),
    employeeTwo: randomUUID(),
    receiverEmployee: randomUUID(),
    customer: randomUUID(),
    order: randomUUID(),
    returnedOrder: randomUUID(),
    stage: randomUUID(),
  };
  let connected = false;
  try {
    await prisma.$connect();
    connected = true;
    await prisma.organization.create({ data: { id: ids.organization, name: `Workflow lifecycle ${suffix}`, code: `WL-${suffix}` } });
    await prisma.legalEntity.create({ data: { id: ids.entity, organizationId: ids.organization, name: `Workflow lifecycle ${suffix}` } });
    await prisma.branch.createMany({
      data: [
        { id: ids.sourceBranch, organizationId: ids.organization, entityId: ids.entity, code: `WS-${suffix}`, name: "Workflow source", city: "Test" },
        { id: ids.destinationBranch, organizationId: ids.organization, entityId: ids.entity, code: `WD-${suffix}`, name: "Workflow destination", city: "Test" },
      ],
    });
    await prisma.department.create({ data: { id: ids.department, organizationId: ids.organization, name: `Lab ${suffix}` } });
    await prisma.role.create({ data: { id: ids.role, organizationId: ids.organization, name: `Lab technician ${suffix}` } });
    await prisma.user.createMany({
      data: [
        { id: ids.claimantOne, organizationId: ids.organization, email: `one-${suffix}@example.invalid`, passwordHash: "test-only", fullName: "Claimant one" },
        { id: ids.claimantTwo, organizationId: ids.organization, email: `two-${suffix}@example.invalid`, passwordHash: "test-only", fullName: "Claimant two" },
        { id: ids.receiver, organizationId: ids.organization, email: `receiver-${suffix}@example.invalid`, passwordHash: "test-only", fullName: "Receiving employee" },
      ],
    });
    await prisma.userRole.createMany({
      data: [
        { userId: ids.claimantOne, roleId: ids.role },
        { userId: ids.claimantTwo, roleId: ids.role },
      ],
    });
    await prisma.employee.createMany({
      data: [
        { id: ids.employeeOne, userId: ids.claimantOne, branchId: ids.sourceBranch, departmentId: ids.department, employeeNumber: `W1-${suffix}`, fullName: "Claimant one", position: "Lab technician", joiningDate: new Date("2026-01-01T00:00:00.000Z") },
        { id: ids.employeeTwo, userId: ids.claimantTwo, branchId: ids.sourceBranch, departmentId: ids.department, employeeNumber: `W2-${suffix}`, fullName: "Claimant two", position: "Lab technician", joiningDate: new Date("2026-01-01T00:00:00.000Z") },
        { id: ids.receiverEmployee, userId: ids.receiver, branchId: ids.destinationBranch, employeeNumber: `WR-${suffix}`, fullName: "Receiving employee", position: "Branch receiver", joiningDate: new Date("2026-01-01T00:00:00.000Z") },
      ],
    });
    await prisma.customer.create({ data: { id: ids.customer, organizationId: ids.organization, customerNumber: `WC-${suffix}`, fullName: "Workflow customer", phone: "0000000000", registeredBranchId: ids.sourceBranch } });
    await prisma.opticalOrder.create({ data: { id: ids.order, organizationId: ids.organization, branchId: ids.sourceBranch, customerId: ids.customer, createdById: ids.claimantOne, number: `WO-${suffix}`, total: new Prisma.Decimal("100.00") } });
    await prisma.opticalOrder.create({ data: { id: ids.returnedOrder, organizationId: ids.organization, branchId: ids.sourceBranch, customerId: ids.customer, createdById: ids.claimantOne, number: `WR-${suffix}`, total: new Prisma.Decimal("100.00") } });
    await prisma.opticalOrderWorkflowStage.create({
      data: {
        id: ids.stage,
        organizationId: ids.organization,
        branchId: ids.sourceBranch,
        orderId: ids.order,
        code: "ASSEMBLY",
        label: "Assembly",
        sequence: 10,
        status: "READY",
        assignedDepartmentId: ids.department,
        assignedRoleId: ids.role,
      },
    });

    assert.equal(canActOnOpticalWorkflowStage({
      userId: ids.claimantOne,
      employeeId: ids.employeeOne,
      assignedEmployeeId: ids.employeeTwo,
      branchManagerUserId: null,
      isSupervisor: false,
      workspaceOnly: false,
    }), false);
    const claim = (employeeId: string) => prisma.$transaction(async (tx) => {
      const current = await tx.opticalOrderWorkflowStage.findUniqueOrThrow({ where: { id: ids.stage } });
      const employee = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, include: { department: true } });
      const roleIds = (await tx.userRole.findMany({ where: { userId: employee.userId! }, select: { roleId: true } })).map(({ roleId }) => roleId);
      if (!canClaimOpticalWorkflowStage({
        employeeDepartmentId: employee.departmentId,
        employeeDepartmentName: employee.department?.name ?? null,
        employeeRoleIds: roleIds,
        assignedDepartmentId: current.assignedDepartmentId,
        assignedDepartmentName: current.assignedDepartment,
        assignedRoleId: current.assignedRoleId,
      })) return 0;
      return (await tx.opticalOrderWorkflowStage.updateMany({
        where: { id: ids.stage, status: "READY", assignedEmployeeId: null },
        data: { assignedEmployeeId: employeeId },
      })).count;
    }, { isolationLevel: "Serializable" });
    const claims = await Promise.allSettled([claim(ids.employeeOne), claim(ids.employeeTwo)]);
    const successfulClaims = claims.filter((result) => result.status === "fulfilled" && result.value === 1);
    const claimConflicts = claims.filter((result) =>
      result.status === "fulfilled" && result.value === 0
      || result.status === "rejected" && result.reason instanceof Prisma.PrismaClientKnownRequestError && result.reason.code === "P2034"
    );
    assert.equal(successfulClaims.length, 1);
    assert.equal(claimConflicts.length, 1);
    const claimedBy = (await prisma.opticalOrderWorkflowStage.findUniqueOrThrow({ where: { id: ids.stage } })).assignedEmployeeId;
    assert.ok(claimedBy === ids.employeeOne || claimedBy === ids.employeeTwo);
    assert.equal((await prisma.opticalOrderWorkflowStage.updateMany({
      where: { id: ids.stage, status: "READY", assignedEmployeeId: claimedBy },
      data: { status: "IN_PROGRESS", startedAt: new Date() },
    })).count, 1);
    assert.equal((await prisma.opticalOrderWorkflowStage.updateMany({
      where: { id: ids.stage, status: "IN_PROGRESS", assignedEmployeeId: claimedBy },
      data: { status: "COMPLETED", completedAt: new Date() },
    })).count, 1);

    const transfer = await prisma.opticalOrderBranchTransfer.create({
      data: {
        organizationId: ids.organization,
        orderId: ids.order,
        sourceBranchId: ids.sourceBranch,
        destinationBranchId: ids.destinationBranch,
        requestedById: ids.claimantOne,
        status: "REQUESTED",
      },
    });
    await prisma.opticalWorkflowDocument.create({
      data: {
        organizationId: ids.organization,
        branchId: ids.destinationBranch,
        orderId: ids.order,
        branchTransferId: transfer.id,
        documentKey: `TRANSFER_RECEIPT_PHOTO_${suffix.replaceAll("-", "")}`,
        category: "TRANSFER_RECEIPT_PHOTO",
        originalName: "received-glasses.png",
        storageKey: `${randomUUID()}.png`,
        mediaType: "image/png",
        byteSize: 8,
        sha256: "a".repeat(64),
        uploadedById: ids.receiver,
      },
    });
    await assert.rejects(() => prisma.opticalOrderBranchTransfer.create({
      data: {
        organizationId: ids.organization,
        orderId: ids.order,
        sourceBranchId: ids.sourceBranch,
        destinationBranchId: ids.destinationBranch,
        requestedById: ids.claimantOne,
        status: "REQUESTED",
      },
    }), (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002");
    assert.equal((await prisma.opticalOrderBranchTransfer.updateMany({
      where: { id: transfer.id, status: "REQUESTED" },
      data: { status: "DISPATCHED", dispatchedById: ids.claimantOne, dispatchedAt: new Date(), dispatchReference: "TEST-PACKAGE" },
    })).count, 1);
    const receive = () => prisma.$transaction(async (tx) => {
      const changed = await tx.opticalOrderBranchTransfer.updateMany({
        where: { id: transfer.id, status: "DISPATCHED" },
        data: {
          status: "RECEIVED",
          receivedById: ids.receiver,
          receivedByName: "Receiving employee",
          receiverIdentityRef: "TEST-ID",
          receiverSignatureRef: "TEST-SIGNATURE",
          receivedAt: new Date(),
        },
      });
      if (changed.count !== 1) return 0;
      const moved = await tx.opticalOrder.updateMany({
        where: { id: ids.order, branchId: ids.sourceBranch },
        data: { branchId: ids.destinationBranch, assignedEmployeeId: null },
      });
      if (moved.count !== 1) throw new Error("Order did not move with accepted transfer.");
      await tx.opticalOrderWorkflowStage.updateMany({ where: { orderId: ids.order }, data: { branchId: ids.destinationBranch, assignedEmployeeId: null } });
      return 1;
    }, { isolationLevel: "Serializable" });
    const receipts = await Promise.allSettled([receive(), receive()]);
    assert.equal(receipts.filter((result) => result.status === "fulfilled" && result.value === 1).length, 1);
    const finalTransfer = await prisma.opticalOrderBranchTransfer.findUniqueOrThrow({
      where: { id: transfer.id },
      include: { receiptDocuments: { select: { category: true, branchId: true, mediaType: true } } },
    });
    const finalOrder = await prisma.opticalOrder.findUniqueOrThrow({ where: { id: ids.order } });
    const finalStage = await prisma.opticalOrderWorkflowStage.findUniqueOrThrow({ where: { id: ids.stage } });
    assert.equal(finalTransfer.status, "RECEIVED");
    assert.equal(finalOrder.branchId, ids.destinationBranch);
    assert.equal(finalStage.branchId, ids.destinationBranch);
    assert.equal(finalStage.assignedEmployeeId, null);
    assert.deepEqual(finalTransfer.receiptDocuments, [{
      category: "TRANSFER_RECEIPT_PHOTO",
      branchId: ids.destinationBranch,
      mediaType: "image/png",
    }]);

    const rejectedTransfer = await prisma.opticalOrderBranchTransfer.create({
      data: {
        organizationId: ids.organization,
        orderId: ids.returnedOrder,
        sourceBranchId: ids.sourceBranch,
        destinationBranchId: ids.destinationBranch,
        requestedById: ids.claimantOne,
        status: "REQUESTED",
      },
    });
    assert.equal((await prisma.opticalOrderBranchTransfer.updateMany({
      where: { id: rejectedTransfer.id, status: "REQUESTED" },
      data: { status: "DISPATCHED", dispatchedById: ids.claimantOne, dispatchedAt: new Date(), dispatchReference: "FORWARD-TEST" },
    })).count, 1);
    assert.equal((await prisma.opticalOrderBranchTransfer.updateMany({
      where: { id: rejectedTransfer.id, status: "DISPATCHED" },
      data: { status: "RETURN_REQUIRED", receiptNote: "Package damaged in transit." },
    })).count, 1);
    await assert.rejects(() => prisma.opticalOrderBranchTransfer.create({
      data: {
        organizationId: ids.organization,
        orderId: ids.returnedOrder,
        sourceBranchId: ids.sourceBranch,
        destinationBranchId: ids.destinationBranch,
        requestedById: ids.claimantOne,
        status: "REQUESTED",
      },
    }), (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002");
    assert.equal((await prisma.opticalOrderBranchTransfer.updateMany({
      where: { id: rejectedTransfer.id, status: "RETURN_REQUIRED" },
      data: {
        status: "RETURN_DISPATCHED",
        returnDispatchedById: ids.receiver,
        returnDispatchedAt: new Date(),
        returnDispatchReference: "RETURN-TEST",
        returnHandedToName: "Return courier",
      },
    })).count, 1);
    await prisma.opticalWorkflowDocument.create({
      data: {
        organizationId: ids.organization,
        branchId: ids.sourceBranch,
        orderId: ids.returnedOrder,
        branchTransferId: rejectedTransfer.id,
        documentKey: `TRANSFER_RETURN_RECEIPT_PHOTO_${suffix.replaceAll("-", "")}`,
        category: "TRANSFER_RETURN_RECEIPT_PHOTO",
        originalName: "returned-glasses.png",
        storageKey: `${randomUUID()}.png`,
        mediaType: "image/png",
        byteSize: 8,
        sha256: "b".repeat(64),
        uploadedById: ids.claimantOne,
      },
    });
    assert.equal((await prisma.opticalOrderBranchTransfer.updateMany({
      where: { id: rejectedTransfer.id, status: "RETURN_DISPATCHED" },
      data: {
        status: "REJECTED",
        returnReceivedById: ids.claimantOne,
        returnReceivedAt: new Date(),
        returnReceivedByName: "Source receiver",
        returnIdentityRef: "RETURN-ID",
        returnSignatureRef: "RETURN-SIGNATURE",
      },
    })).count, 1);
    const finalReturnTransfer = await prisma.opticalOrderBranchTransfer.findUniqueOrThrow({
      where: { id: rejectedTransfer.id },
      include: { receiptDocuments: { select: { category: true, branchId: true, mediaType: true } } },
    });
    const stillAtSource = await prisma.opticalOrder.findUniqueOrThrow({ where: { id: ids.returnedOrder } });
    assert.equal(finalReturnTransfer.status, "REJECTED");
    assert.equal(finalReturnTransfer.returnDispatchReference, "RETURN-TEST");
    assert.equal(finalReturnTransfer.returnSignatureRef, "RETURN-SIGNATURE");
    assert.deepEqual(finalReturnTransfer.receiptDocuments, [{
      category: "TRANSFER_RETURN_RECEIPT_PHOTO",
      branchId: ids.sourceBranch,
      mediaType: "image/png",
    }]);
    assert.equal(stillAtSource.branchId, ids.sourceBranch);
  } finally {
    if (connected) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.opticalWorkflowDocument.deleteMany({ where: { orderId: { in: [ids.order, ids.returnedOrder] } } });
          await tx.opticalOrderBranchTransfer.deleteMany({ where: { orderId: { in: [ids.order, ids.returnedOrder] } } });
          await tx.opticalOrderWorkflowEvent.deleteMany({ where: { orderId: { in: [ids.order, ids.returnedOrder] } } });
          await tx.opticalOrderWorkflowStage.deleteMany({ where: { orderId: { in: [ids.order, ids.returnedOrder] } } });
          await tx.opticalCustodyEvent.deleteMany({ where: { orderId: { in: [ids.order, ids.returnedOrder] } } });
          await tx.opticalOrder.deleteMany({ where: { id: { in: [ids.order, ids.returnedOrder] } } });
          await tx.customer.deleteMany({ where: { id: ids.customer } });
          await tx.employee.deleteMany({ where: { id: { in: [ids.employeeOne, ids.employeeTwo, ids.receiverEmployee] } } });
          await tx.userRole.deleteMany({ where: { userId: { in: [ids.claimantOne, ids.claimantTwo, ids.receiver] } } });
          await tx.user.deleteMany({ where: { id: { in: [ids.claimantOne, ids.claimantTwo, ids.receiver] } } });
          await tx.role.deleteMany({ where: { id: ids.role } });
          await tx.department.deleteMany({ where: { id: ids.department } });
          await tx.branch.deleteMany({ where: { id: { in: [ids.sourceBranch, ids.destinationBranch] } } });
          await tx.legalEntity.deleteMany({ where: { id: ids.entity } });
          await tx.organization.deleteMany({ where: { id: ids.organization } });
        }, { timeout: 15000 });
      } finally {
        await prisma.$disconnect();
      }
    }
  }
});
