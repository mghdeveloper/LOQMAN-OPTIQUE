import { getCurrentUser } from "@/lib/auth";
import {
  OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE,
  OpticalWorkflowDocumentError,
  storeOpticalWorkflowDocument,
} from "@/lib/optical-workflow-document-storage";

function canManagePrescriptions(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return user.roles.includes("Super Administrator") ||
    (user.permissions.has("view_prescriptions") && user.permissions.has("edit_customers"));
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canManagePrescriptions(user)) {
    return Response.json({ error: "You do not have permission to upload prescription attachments." }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE + 64 * 1024) {
    return Response.json({ error: "The attachment must be smaller than 10 MB." }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid prescription attachment upload." }, { status: 400 });
    }
    throw error;
  }
  const entries = formData.getAll("file");
  if (entries.length !== 1 || !(entries[0] instanceof File)) {
    return Response.json({ error: "Choose one PDF, JPEG, PNG, or WebP attachment." }, { status: 400 });
  }

  try {
    const stored = await storeOpticalWorkflowDocument(user.organizationId, entries[0]);
    return Response.json({ attachmentUrl: `/api/prescription-attachments/${stored.storageKey}` });
  } catch (error) {
    if (error instanceof OpticalWorkflowDocumentError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
