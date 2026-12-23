import { createHash } from "node:crypto";
import { getCurrentUser } from "@/lib/auth";
import { canViewOpticalWorkflowDocuments, findAccessibleOpticalWorkflowDocument } from "@/lib/optical-workflow-access";
import { readOpticalWorkflowDocument } from "@/lib/optical-workflow-document-storage";
import { getPrisma } from "@/lib/prisma";
import { employeeAssignedWorkflowStageWhere } from "@/lib/optical-workflow-access";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canViewOpticalWorkflowDocuments(user)) {
    return Response.json({ error: "You do not have permission to view optical order documents." }, { status: 403 });
  }
  const { id } = await params;
  const prisma = getPrisma();
  let document = await findAccessibleOpticalWorkflowDocument(prisma, {
      id,
      organizationId: user.organizationId,
      scopeAllBranches: user.scopeAllBranches || user.workspaceOnly,
      branchIds: user.branchIds,
    });
  if (!document && !user.scopeAllBranches && user.branchIds.length) {
    document = await prisma.opticalWorkflowDocument.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
        branchTransferId: { not: null },
        category: { in: ["TRANSFER_RECEIPT_PHOTO", "TRANSFER_RETURN_RECEIPT_PHOTO"] },
        branchTransfer: {
          is: {
            OR: [
              { sourceBranchId: { in: user.branchIds } },
              { destinationBranchId: { in: user.branchIds } },
            ],
          },
        },
      },
      select: {
        id: true,
        orderId: true,
        stageId: true,
        branchId: true,
        branchTransferId: true,
        category: true,
        storageKey: true,
        originalName: true,
        mediaType: true,
        byteSize: true,
        sha256: true,
        organizationId: true,
      },
    });
  }
  if (!document) return Response.json({ error: "Optical document not found in your branch scope." }, { status: 404 });
  if (user.workspaceOnly) {
    const prisma = getPrisma();
    const employee = await prisma.employee.findFirst({
      where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
      select: { id: true, branchId: true },
    });
    if (document.branchTransferId && employee) {
      const transfer = await prisma.opticalOrderBranchTransfer.findFirst({
        where: { id: document.branchTransferId, organizationId: user.organizationId, orderId: document.orderId },
        select: { sourceBranchId: true, destinationBranchId: true, status: true },
      });
      const isTransferReceipt = document.category === "TRANSFER_RECEIPT_PHOTO"
        && employee.branchId === transfer?.destinationBranchId
        && ["DISPATCHED", "RECEIVED"].includes(transfer.status);
      const isReturnReceipt = document.category === "TRANSFER_RETURN_RECEIPT_PHOTO"
        && employee.branchId === transfer?.sourceBranchId
        && ["RETURN_DISPATCHED", "REJECTED"].includes(transfer.status);
      if ((!isTransferReceipt && !isReturnReceipt) || employee.branchId !== document.branchId) {
        return Response.json({ error: "This transfer photo is outside your receiving branch." }, { status: 403 });
      }
    } else {
      const assignment = employee ? await prisma.opticalOrderWorkflowStage.findFirst({
        where: employeeAssignedWorkflowStageWhere({
          orderId: document.orderId,
          employeeId: employee.id,
          ...(document.stageId ? { stageId: document.stageId } : {}),
        }),
        select: { id: true },
      }) : null;
      if (!assignment || employee?.branchId !== document.branchId) return Response.json({ error: "This document is not linked to work assigned to your employee profile." }, { status: 403 });
    }
  }
  const bytes = await readOpticalWorkflowDocument(document.organizationId, document.storageKey);
  if (!bytes) return Response.json({ error: "Optical document file is missing." }, { status: 404 });
  if (bytes.byteLength !== document.byteSize || createHash("sha256").update(bytes).digest("hex") !== document.sha256) {
    throw new Error("Stored optical document integrity does not match its database metadata.");
  }
  const inlineImage = new URL(request.url).searchParams.get("inline") === "1" && document.mediaType.startsWith("image/");
  return new Response(bytes, {
    headers: {
      "Content-Type": document.mediaType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": inlineImage
        ? `inline; filename="${document.originalName}"; filename*=UTF-8''${encodeURIComponent(document.originalName)}`
        : `attachment; filename="${document.originalName}"; filename*=UTF-8''${encodeURIComponent(document.originalName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
