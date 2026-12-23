import { timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";

function hasValidCronAuthorization(request: Request, secret: string) {
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const expectedBytes = Buffer.from(secret);
  const providedBytes = Buffer.from(provided);
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

function getEscalationAfterDays(value: Prisma.JsonValue | null) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 2;
  const configured = value.escalationAfterDays;
  return typeof configured === "number" && Number.isInteger(configured) && configured >= 1 && configured <= 365 ? configured : 2;
}

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return Response.json({ error: "Optical workflow scheduler is not configured." }, { status: 503 });
  if (!hasValidCronAuthorization(request, secret)) return Response.json({ error: "Unauthorized scheduler request." }, { status: 401 });

  const now = new Date();
  const dueThrough = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const prisma = getPrisma();
  const stages = await prisma.opticalOrderWorkflowStage.findMany({
    where: {
      status: { in: ["READY", "IN_PROGRESS"] },
      dueAt: { lte: dueThrough },
      order: { status: { notIn: ["CANCELLED", "DELIVERED"] } },
    },
    select: {
      id: true,
      organizationId: true,
      branchId: true,
      code: true,
      label: true,
      dueAt: true,
      assignedEmployee: { select: { userId: true } },
      branch: { select: { manager: { select: { userId: true } } } },
      order: { select: { number: true, workflowTemplateSnapshot: true } },
    },
    orderBy: { dueAt: "asc" },
    take: 2000,
  });

  let notificationsCreated = 0;
  const dayKey = now.toISOString().slice(0, 10);
  for (const stage of stages) {
    if (!stage.dueAt) continue;
    const overdueDays = Math.max(0, Math.floor((now.getTime() - stage.dueAt.getTime()) / 86400000));
    const overdue = stage.dueAt.getTime() <= now.getTime();
    const escalationAfterDays = getEscalationAfterDays(stage.order.workflowTemplateSnapshot);
    const recipients = new Set<string>();
    if (stage.assignedEmployee?.userId) recipients.add(stage.assignedEmployee.userId);
    if (overdue && overdueDays >= escalationAfterDays && stage.branch.manager?.userId) {
      recipients.add(stage.branch.manager.userId);
    }
    if (!recipients.size) continue;

    const notificationType = overdue ? "optical_workflow.stage_overdue" : "optical_workflow.stage_due_soon";
    const title = overdue ? "Optical workflow stage overdue" : "Optical workflow stage due soon";
    const message = overdue
      ? `${stage.order.number}: ${stage.label} is ${overdueDays} day(s) overdue.`
      : `${stage.order.number}: ${stage.label} is due within 24 hours.`;
    const result = await prisma.userNotification.createMany({
      data: [...recipients].map((userId) => ({
        organizationId: stage.organizationId,
        userId,
        branchId: stage.branchId,
        type: notificationType,
        title,
        message,
        href: "/orders",
        sourceId: `${stage.id}:${dayKey}`,
      })),
      skipDuplicates: true,
    });
    notificationsCreated += result.count;
  }
  const lensRequirements = await prisma.lensProcurementRequirement.findMany({
    where: {
      status: { in: ["OPEN", "APPROVED", "ORDERED"] },
      OR: [{ expectedAt: { lte: dueThrough } }, { expectedAt: null }],
      organizationId: { not: "" },
    },
    select: {
      id: true,
      organizationId: true,
      eye: true,
      status: true,
      expectedAt: true,
      createdAt: true,
      supplier: { select: { leadTimeDays: true, escalationAfterDays: true } },
      opticalOrder: { select: { number: true, branchId: true, branch: { select: { manager: { select: { userId: true } } } }, assignedEmployee: { select: { userId: true } } } },
    },
    take: 2000,
  });
  for (const requirement of lensRequirements) {
    const expectedAt = requirement.expectedAt ?? new Date(requirement.createdAt.getTime() + (requirement.supplier.leadTimeDays ?? 7) * 86400000);
    const overdue = expectedAt.getTime() <= now.getTime();
    if (!overdue) continue;
    const overdueDays = Math.max(0, Math.floor((now.getTime() - expectedAt.getTime()) / 86400000));
    if (overdueDays < requirement.supplier.escalationAfterDays) continue;
    const recipients = new Set<string>();
    if (requirement.opticalOrder.assignedEmployee?.userId) recipients.add(requirement.opticalOrder.assignedEmployee.userId);
    if (requirement.opticalOrder.branch.manager?.userId) recipients.add(requirement.opticalOrder.branch.manager.userId);
    const result = await prisma.userNotification.createMany({
      data: [...recipients].map((userId) => ({
        organizationId: requirement.organizationId,
        userId,
        branchId: requirement.opticalOrder.branchId,
        type: "optical_supplier.lens_overdue",
        title: "Optical supplier lens overdue",
        message: `${requirement.opticalOrder.number}: ${requirement.eye} lens procurement is ${overdueDays} day(s) overdue.`,
        href: "/purchasing",
        sourceId: `${requirement.id}:${dayKey}`,
      })),
      skipDuplicates: true,
    });
    notificationsCreated += result.count;
  }
  return Response.json({ stagesChecked: stages.length, supplierRequirementsChecked: lensRequirements.length, notificationsCreated, checkedAt: now.toISOString() });
}
