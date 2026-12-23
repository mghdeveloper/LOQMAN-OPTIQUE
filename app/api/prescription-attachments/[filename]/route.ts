import { getCurrentUser } from "@/lib/auth";
import { isStoredPrescriptionAttachmentUrl } from "@/lib/prescription-attachment";
import {
  readOpticalWorkflowDocument,
  removeOpticalWorkflowDocument,
} from "@/lib/optical-workflow-document-storage";
import { getPrisma } from "@/lib/prisma";

function canViewPrescriptions(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return user.roles.includes("Super Administrator") || user.permissions.has("view_prescriptions");
}

function canManagePrescriptions(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return user.roles.includes("Super Administrator") ||
    (user.permissions.has("view_prescriptions") && user.permissions.has("edit_customers"));
}

function attachmentUrl(filename: string) {
  return `/api/prescription-attachments/${filename}`;
}

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canViewPrescriptions(user)) {
    return Response.json({ error: "You do not have permission to view prescription attachments." }, { status: 403 });
  }

  const { filename } = await params;
  const url = attachmentUrl(filename);
  if (!isStoredPrescriptionAttachmentUrl(url)) return Response.json({ error: "Attachment not found." }, { status: 404 });
  const prescription = await getPrisma().customerPrescription.findFirst({
    where: {
      attachmentUrl: url,
      customer: { organizationId: user.organizationId },
      ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
    },
    select: { customerId: true },
  });
  if (!prescription) return Response.json({ error: "Attachment not found in your access scope." }, { status: 404 });

  const bytes = await readOpticalWorkflowDocument(user.organizationId, filename);
  if (!bytes) return Response.json({ error: "Prescription attachment file is missing." }, { status: 404 });
  const extension = filename.split(".").pop()?.toLowerCase();
  const contentType = extension === "pdf" ? "application/pdf"
    : extension === "jpg" ? "image/jpeg"
      : extension === "png" ? "image/png"
        : "image/webp";
  return new Response(bytes, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canManagePrescriptions(user)) {
    return Response.json({ error: "You do not have permission to remove prescription attachments." }, { status: 403 });
  }

  const { filename } = await params;
  const url = attachmentUrl(filename);
  if (!isStoredPrescriptionAttachmentUrl(url)) return Response.json({ error: "Attachment not found." }, { status: 404 });
  const referenced = await getPrisma().customerPrescription.findFirst({
    where: { attachmentUrl: url, customer: { organizationId: user.organizationId } },
    select: { id: true },
  });
  if (referenced) return Response.json({ error: "This attachment is still in use by a prescription." }, { status: 409 });

  await removeOpticalWorkflowDocument(user.organizationId, filename);
  return Response.json({ success: true });
}
