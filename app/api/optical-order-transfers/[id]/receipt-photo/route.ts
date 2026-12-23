import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import {
  OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE,
  OpticalWorkflowDocumentError,
  removeOpticalWorkflowDocument,
  storeOpticalWorkflowDocument,
} from "@/lib/optical-workflow-document-storage";
import { getPrisma } from "@/lib/prisma";
import { z } from "zod";

const receiptTypeSchema = z.enum(["BRANCH_RECEIPT", "RETURN_RECEIPT"]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("manage_optical_workflow")) {
    return Response.json({ error: "You do not have permission to attach branch receipt photos." }, { status: 403 });
  }

  const { id } = await params;
  const prisma = getPrisma();
  const maximumRequestBytes = OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE + 64 * 1024;
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maximumRequestBytes) {
    return Response.json({ error: "The receipt photo exceeds the 10 MB limit." }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid receipt photo upload." }, { status: 400 });
    }
    throw error;
  }
  const files = formData.getAll("photo");
  const photo = files[0];
  const receiptType = receiptTypeSchema.safeParse(formData.get("receiptType"));
  if (files.length !== 1 || !(photo instanceof File) || photo.size < 1) {
    return Response.json({ error: "Choose one optional receipt photo." }, { status: 400 });
  }
  if (!receiptType.success) return Response.json({ error: "Select a valid receipt type." }, { status: 400 });
  if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) {
    return Response.json({ error: "Use a JPEG, PNG, or WebP image for receipt evidence." }, { status: 400 });
  }
  if (photo.size > OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE) {
    return Response.json({ error: "The receipt photo must be 10 MB or smaller." }, { status: 413 });
  }

  const transfer = await prisma.opticalOrderBranchTransfer.findFirst({
    where: { id, organizationId: user.organizationId },
    select: {
      id: true,
      orderId: true,
      sourceBranchId: true,
      destinationBranchId: true,
      status: true,
    },
  });
  if (!transfer) return Response.json({ error: "Branch transfer not found." }, { status: 404 });
  const branchId = receiptType.data === "BRANCH_RECEIPT" ? transfer.destinationBranchId : transfer.sourceBranchId;
  const expectedStatus = receiptType.data === "BRANCH_RECEIPT" ? "DISPATCHED" : "RETURN_DISPATCHED";
  if (transfer.status !== expectedStatus) {
    return Response.json({ error: "The transfer is not awaiting this branch receipt." }, { status: 409 });
  }
  if (!user.scopeAllBranches && !user.branchIds.includes(branchId)) {
    return Response.json({ error: "The receipt branch is outside your access." }, { status: 403 });
  }
  const employee = await prisma.employee.findFirst({
    where: {
      userId: user.id,
      branchId,
      status: "ACTIVE",
      branch: { organizationId: user.organizationId, status: "ACTIVE" },
    },
    select: { id: true },
  });
  if (!employee) return Response.json({ error: "An active employee profile at the receiving branch is required." }, { status: 403 });

  let stored: Awaited<ReturnType<typeof storeOpticalWorkflowDocument>>;
  try {
    stored = await storeOpticalWorkflowDocument(user.organizationId, photo);
  } catch (error) {
    if (error instanceof OpticalWorkflowDocumentError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const currentTransfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: {
          id: transfer.id,
          organizationId: user.organizationId,
          status: expectedStatus,
          ...(receiptType.data === "BRANCH_RECEIPT"
            ? { destinationBranchId: branchId }
            : { sourceBranchId: branchId }),
        },
        select: { id: true, orderId: true },
      });
      if (!currentTransfer) throw new Error("The transfer is no longer awaiting this receipt.");
      const currentEmployee = await tx.employee.findFirst({
        where: {
          id: employee.id,
          userId: user.id,
          branchId,
          status: "ACTIVE",
          branch: { organizationId: user.organizationId, status: "ACTIVE" },
        },
        select: { id: true },
      });
      if (!currentEmployee) throw new Error("An active employee profile at the receiving branch is required.");
      const category = receiptType.data === "BRANCH_RECEIPT"
        ? "TRANSFER_RECEIPT_PHOTO"
        : "TRANSFER_RETURN_RECEIPT_PHOTO";
      const alreadyAttached = await tx.opticalWorkflowDocument.findFirst({
        where: { branchTransferId: transfer.id, category },
        select: { id: true, originalName: true, mediaType: true, byteSize: true, uploadedById: true },
      });
      if (alreadyAttached) {
        if (alreadyAttached.uploadedById !== user.id) throw new Error("A receipt photo is already attached to this transfer.");
        return {
          isNew: false,
          document: {
            id: alreadyAttached.id,
            originalName: alreadyAttached.originalName,
            mediaType: alreadyAttached.mediaType,
            byteSize: alreadyAttached.byteSize,
          },
        };
      }
      const document = await tx.opticalWorkflowDocument.create({
        data: {
          organizationId: user.organizationId,
          branchId,
          orderId: transfer.orderId,
          branchTransferId: transfer.id,
          documentKey: `${category}_${transfer.id.replaceAll("-", "")}`,
          version: 1,
          category,
          uploadedById: user.id,
          ...stored,
        },
        select: { id: true, originalName: true, mediaType: true, byteSize: true },
      });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_order.branch_transfer_receipt_photo_uploaded",
          entity: "OpticalOrderBranchTransfer",
          entityId: transfer.id,
          branchId,
          metadata: { orderId: transfer.orderId, receiptType: receiptType.data, documentId: document.id },
        },
      });
      return { isNew: true, document };
    }, { isolationLevel: "Serializable" });
    if (!result.isNew) await removeOpticalWorkflowDocument(user.organizationId, stored.storageKey);
    return Response.json({ document: result.document });
  } catch (error) {
    try {
      await removeOpticalWorkflowDocument(user.organizationId, stored.storageKey);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Receipt photo upload failed and the stored file could not be removed.");
    }
    if (error instanceof Error && (
      error.message.startsWith("The transfer is no longer awaiting") ||
      error.message.startsWith("An active employee") ||
      error.message.startsWith("A receipt photo is already")
    )) return Response.json({ error: error.message }, { status: 409 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return Response.json({ error: "The transfer changed while the receipt photo was uploading. Refresh and retry." }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return Response.json({ error: "A receipt photo was attached concurrently. Refresh the transfer." }, { status: 409 });
    }
    throw error;
  }
}
