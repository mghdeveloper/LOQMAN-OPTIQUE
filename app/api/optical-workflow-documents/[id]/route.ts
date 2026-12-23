import { createHash } from "node:crypto";
import { getCurrentUser } from "@/lib/auth";
import { canViewOpticalWorkflowDocuments, findAccessibleOpticalWorkflowDocument } from "@/lib/optical-workflow-access";
import { readOpticalWorkflowDocument } from "@/lib/optical-workflow-document-storage";
import { getPrisma } from "@/lib/prisma";
import { employeeAssignedWorkflowStageWhere } from "@/lib/optical-workflow-access";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canViewOpticalWorkflowDocuments(user)) {
    return Response.json({ error: "You do not have permission to view optical order documents." }, { status: 403 });
  }
  const { id } = await params;
  const document = await findAccessibleOpticalWorkflowDocument(getPrisma(), {
      id,
      organizationId: user.organizationId,
      scopeAllBranches: user.scopeAllBranches,
      branchIds: user.branchIds,
    });
  if (!document) return Response.json({ error: "Optical document not found in your branch scope." }, { status: 404 });
    if (user.workspaceOnly) {
      const prisma = getPrisma();
      const employee = await prisma.employee.findFirst({
        where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
        select: { id: true, branchId: true },
      });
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
  const bytes = await readOpticalWorkflowDocument(document.organizationId, document.storageKey);
  if (!bytes) return Response.json({ error: "Optical document file is missing." }, { status: 404 });
  if (bytes.byteLength !== document.byteSize || createHash("sha256").update(bytes).digest("hex") !== document.sha256) {
    throw new Error("Stored optical document integrity does not match its database metadata.");
  }
  return new Response(bytes, {
    headers: {
      "Content-Type": document.mediaType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `attachment; filename="${document.originalName}"; filename*=UTF-8''${encodeURIComponent(document.originalName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
