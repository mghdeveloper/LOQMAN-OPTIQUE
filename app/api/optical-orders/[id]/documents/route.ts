import { getCurrentUser } from "@/lib/auth";
import {
  OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE,
  OPTICAL_WORKFLOW_DOCUMENT_MAX_FILES,
  OpticalWorkflowDocumentError,
  removeOpticalWorkflowDocument,
  sanitizeOpticalDocumentName,
  storeOpticalWorkflowDocument,
} from "@/lib/optical-workflow-document-storage";
import { getPrisma } from "@/lib/prisma";
import { canPerformWorkflowStageByPermission, canUserWorkCrossBranchAtHub, hasAnyWorkflowStepPermission } from "@/lib/optical-workflow-permissions";
import { Prisma } from "@prisma/client";
import { z } from "zod";

const uploadSchema = z.object({
  documentKey: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,39}$/),
  category: z.enum(["FRAME_CARD", "OPTICAL_PRESCRIPTION", "PRESCRIPTION", "FRAME", "INSURANCE", "ACCESSORY", "LAB_QC", "ORDER", "ORDER_PAYMENT", "WARRANTY", "OTHER"]),
  stageId: z.union([z.uuid(), z.literal("")]),
});

function canViewWorkflow(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return user.roles.includes("Super Administrator")
    || user.permissions.has("view_optical_workflow")
    || user.permissions.has("manage_optical_workflow")
    || hasAnyWorkflowStepPermission(user.permissions);
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canViewWorkflow(user)) return Response.json({ error: "You do not have permission to view optical order documents." }, { status: 403 });
  const { id } = await params;
  const prisma = getPrisma();
  const employee = user.workspaceOnly ? await prisma.employee.findFirst({
    where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
    select: { id: true, branchId: true },
  }) : null;
  const assignedStageIds = user.workspaceOnly && employee ? await prisma.opticalOrderWorkflowStage.findMany({
    where: { orderId: id, assignedEmployeeId: employee.id, branchId: employee.branchId },
    select: { id: true },
  }) : null;
  if (user.workspaceOnly && (!employee || !assignedStageIds?.length)) {
    return Response.json({ error: "This order is not assigned to your employee profile." }, { status: 403 });
  }
  const documents = await prisma.opticalWorkflowDocument.findMany({
    where: {
      orderId: id,
      organizationId: user.organizationId,
      branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
      ...(user.workspaceOnly ? { stageId: { in: assignedStageIds!.map(({ id: stageId }) => stageId) } } : {}),
    },
    select: {
      id: true,
      documentKey: true,
      version: true,
      category: true,
      originalName: true,
      mediaType: true,
      byteSize: true,
      sha256: true,
      uploadedAt: true,
      uploadedBy: { select: { fullName: true } },
    },
    orderBy: [{ documentKey: "asc" }, { version: "desc" }],
  });
  return Response.json({ documents });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  const hasManagePermission = user.roles.includes("Super Administrator") || user.permissions.has("manage_optical_workflow");
  const hasStepPerm = hasAnyWorkflowStepPermission(user.permissions);
  const canManage = hasManagePermission && !user.workspaceOnly;
  if (!hasManagePermission && !user.permissions.has("view_optical_workflow") && !hasStepPerm) {
    return Response.json({ error: "You do not have permission to upload optical order documents." }, { status: 403 });
  }
  const { id } = await params;
  const prisma = getPrisma();
  const actorEmpForHub = await prisma.employee.findFirst({
    where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
    select: { id: true, branchId: true, branch: { select: { isMainHub: true } } },
  });
  const canCrossBranch = canUserWorkCrossBranchAtHub({
    isMainHubEmployee: Boolean(actorEmpForHub?.branch.isMainHub),
    permissions: user.permissions,
    roles: user.roles,
  });
  const order = await prisma.opticalOrder.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
      branch: user.scopeAllBranches || canCrossBranch ? {} : { id: { in: user.branchIds } },
    },
    select: { id: true, branchId: true, number: true },
  });
  if (!order) return Response.json({ error: "Optical order not found in your branch scope." }, { status: 404 });
  const employee = actorEmpForHub && (actorEmpForHub.branchId === order.branchId || canCrossBranch)
    ? actorEmpForHub
    : await prisma.employee.findFirst({
        where: { userId: user.id, branchId: order.branchId, status: "ACTIVE" },
        select: { id: true },
      });
  if (!canManage && !employee) return Response.json({ error: "An active employee link at this order's branch is required." }, { status: 403 });

  const maximumRequestBytes = OPTICAL_WORKFLOW_DOCUMENT_MAX_FILES * OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE + 64 * 1024;
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maximumRequestBytes) {
    return Response.json({ error: "Upload size exceeds the allowed limit." }, { status: 413 });
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError) return Response.json({ error: "Invalid optical document upload." }, { status: 400 });
    throw error;
  }
  const entries = formData.getAll("files");
  const files = entries.filter((entry): entry is File => entry instanceof File);
  const parsed = uploadSchema.safeParse({
    documentKey: formData.get("documentKey"),
    category: formData.get("category"),
    stageId: formData.get("stageId") ?? "",
  });
  if (!parsed.success) return Response.json({ error: "Choose a valid document type and workflow stage." }, { status: 400 });
  if ((user.workspaceOnly || !canManage) && !parsed.data.stageId) {
    return Response.json({ error: "Employee uploads must be attached to a step assigned to your employee profile." }, { status: 403 });
  }
  if (entries.length < 1 || entries.length > OPTICAL_WORKFLOW_DOCUMENT_MAX_FILES || files.length !== entries.length) {
    return Response.json({ error: `Choose between 1 and ${OPTICAL_WORKFLOW_DOCUMENT_MAX_FILES} documents.` }, { status: 400 });
  }
  if (files.reduce((total, file) => total + file.size, 0) > maximumRequestBytes) {
    return Response.json({ error: "Upload size exceeds the allowed limit." }, { status: 413 });
  }
  if (parsed.data.stageId) {
    const stage = await prisma.opticalOrderWorkflowStage.findFirst({
      where: {
        id: parsed.data.stageId,
        orderId: order.id,
        organizationId: user.organizationId,
        branchId: order.branchId,
      },
      select: { id: true, code: true, status: true, assignedEmployeeId: true },
    });
    const allowedByStepPerm = Boolean(stage && canPerformWorkflowStageByPermission({
      stageCode: stage.code,
      permissions: user.permissions,
      roles: user.roles,
    }));
    const allowedByAssignment = Boolean(stage && employee && stage.assignedEmployeeId === employee.id);
    if (!stage || (!canManage && !allowedByStepPerm && !allowedByAssignment)) {
      return Response.json({ error: "Choose an active workflow step assigned to your employee profile." }, { status: 400 });
    }
    if (!canManage && !["READY", "IN_PROGRESS", "COMPLETED"].includes(stage.status)) {
      return Response.json({ error: "Choose an active workflow step assigned to your employee profile." }, { status: 400 });
    }
  }
  if (await prisma.opticalWorkflowDocument.count({ where: { orderId: order.id } }) + files.length > 250) {
    return Response.json({ error: "This order has reached its document version limit." }, { status: 400 });
  }

  const stored: Awaited<ReturnType<typeof storeOpticalWorkflowDocument>>[] = [];
  try {
    for (const file of files) stored.push(await storeOpticalWorkflowDocument(user.organizationId, file));
    const documents = await prisma.$transaction(async (tx) => {
      const currentCount = await tx.opticalWorkflowDocument.count({ where: { orderId: order.id } });
      if (currentCount + stored.length > 250) throw new OpticalWorkflowDocumentError("The order document version limit was reached. Refresh and retry.");
      const latest = await tx.opticalWorkflowDocument.findFirst({
        where: { orderId: order.id, documentKey: parsed.data.documentKey },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const firstVersion = (latest?.version ?? 0) + 1;
      if (firstVersion + stored.length - 1 > 50) throw new OpticalWorkflowDocumentError("This document has reached its version limit.");
      const created = [];
      for (const [index, document] of stored.entries()) {
        created.push(await tx.opticalWorkflowDocument.create({
          data: {
            organizationId: user.organizationId,
            branchId: order.branchId,
            orderId: order.id,
            stageId: parsed.data.stageId || null,
            documentKey: parsed.data.documentKey,
            version: firstVersion + index,
            category: parsed.data.category,
            uploadedById: user.id,
            ...document,
          },
          select: { id: true, documentKey: true, version: true, originalName: true, mediaType: true, byteSize: true },
        }));
      }
      if (parsed.data.stageId) {
        const actorEmployee = await tx.employee.findFirst({
          where: { userId: user.id, branchId: order.branchId, status: "ACTIVE" },
          select: { id: true },
        });
        await tx.opticalOrderWorkflowEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: order.branchId,
            orderId: order.id,
            stageId: parsed.data.stageId,
            actorId: user.id,
            actorEmployeeId: actorEmployee?.id ?? null,
            actorNameSnapshot: user.fullName,
            roleSnapshot: user.roles.join(", "),
            action: "DOCUMENT_VERSION_ADDED",
            notes: `${parsed.data.documentKey}: ${created.map((document) => `v${document.version}`).join(", ")}`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_workflow.document_uploaded",
          entity: "OpticalOrder",
          entityId: order.id,
          branchId: order.branchId,
          metadata: {
            documentKey: parsed.data.documentKey,
            category: parsed.data.category,
            documentCount: created.length,
            versions: created.map(({ version }) => version),
            names: created.map(({ originalName }) => sanitizeOpticalDocumentName(originalName)),
          },
        },
      });
      return created;
    }, { isolationLevel: "Serializable" });
    return Response.json({ documents });
  } catch (error) {
    const cleanupResults = await Promise.allSettled(stored.map((document) => removeOpticalWorkflowDocument(user.organizationId, document.storageKey)));
    const cleanupErrors = cleanupResults.filter((result): result is PromiseRejectedResult => result.status === "rejected").map((result) => result.reason);
    if (cleanupErrors.length) throw new AggregateError([error, ...cleanupErrors], "Optical document upload failed and stored files could not all be removed.");
    if (error instanceof OpticalWorkflowDocumentError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return Response.json({ error: "A newer document version was uploaded concurrently. Refresh and retry." }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return Response.json({ error: "Document versions changed concurrently. Refresh and retry." }, { status: 409 });
    }
    throw error;
  }
}
