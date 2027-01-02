import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { datasetProofPhotoUrl, getDatasetProofPhotoFilename } from "@/lib/dataset-proof-photo";
import { getDatasetToday } from "@/lib/dataset-date";
import {
  OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE,
  OpticalWorkflowDocumentError,
  removeOpticalWorkflowDocument,
  storeOpticalWorkflowDocument,
} from "@/lib/optical-workflow-document-storage";
import { getPrisma } from "@/lib/prisma";
import { notifyOwnersOfBranchDatasetEntry } from "@/lib/owner-push";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("dataset_branch_entry")) {
    return Response.json({ error: "You do not have permission to attach dataset proof photos." }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE + 64 * 1024) {
    return Response.json({ error: "The proof photo exceeds the 10 MB limit." }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid proof photo upload." }, { status: 400 });
    }
    throw error;
  }
  const entryId = String(formData.get("entryId") ?? "");
  const file = formData.get("file");
  if (!entryId || !(file instanceof File) || file.size < 1) {
    return Response.json({ error: "Choose one proof photo for a saved invoice." }, { status: 400 });
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return Response.json({ error: "Use a JPEG, PNG, or WebP image for proof." }, { status: 400 });
  }
  if (file.size > OPTICAL_WORKFLOW_DOCUMENT_MAX_FILE_SIZE) {
    return Response.json({ error: "The proof photo must be 10 MB or smaller." }, { status: 413 });
  }

  const prisma = getPrisma();
  const today = new Date(`${getDatasetToday()}T00:00:00.000Z`);
  const entry = await prisma.datasetEntry.findFirst({
    where: {
      id: entryId,
      organizationId: user.organizationId,
      branchId: { in: user.branchIds },
      day: today,
      station: { in: ["branch", "branch_old_balance"] },
    },
    select: { id: true, branchId: true, station: true, invoiceNumber: true, proofPhotoUrl: true },
  });
  if (!entry) return Response.json({ error: "Today's invoice row was not found in your branch access." }, { status: 404 });

  let stored: Awaited<ReturnType<typeof storeOpticalWorkflowDocument>>;
  try {
    stored = await storeOpticalWorkflowDocument(user.organizationId, file);
  } catch (error) {
    if (error instanceof OpticalWorkflowDocumentError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
  const proofPhotoUrl = datasetProofPhotoUrl(stored.storageKey);

  let updated: Awaited<ReturnType<typeof prisma.datasetEntry.updateMany>>;
  try {
    updated = await prisma.datasetEntry.updateMany({
      where: {
        id: entry.id,
        organizationId: user.organizationId,
        branchId: entry.branchId,
        day: today,
        station: entry.station,
        proofPhotoUrl: entry.proofPhotoUrl,
      },
      data: { proofPhotoUrl },
    });
  } catch (error) {
    try {
      await removeOpticalWorkflowDocument(user.organizationId, stored.storageKey);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Proof photo could not be attached or cleaned up.");
    }
    throw error;
  }
  if (updated.count !== 1) {
    await removeOpticalWorkflowDocument(user.organizationId, stored.storageKey);
    return Response.json({ error: "This invoice row changed while the photo was uploading. Refresh and retry." }, { status: 409 });
  }

  const oldFilename = entry.proofPhotoUrl ? getDatasetProofPhotoFilename(entry.proofPhotoUrl) : null;
  if (oldFilename) await removeOpticalWorkflowDocument(user.organizationId, oldFilename);
  const branch = await prisma.branch.findFirst({
    where: { id: entry.branchId, organizationId: user.organizationId },
    select: { name: true },
  });
  if (branch && (entry.station === "branch" || entry.station === "branch_old_balance")) {
    await notifyOwnersOfBranchDatasetEntry({
      organizationId: user.organizationId,
      branchId: entry.branchId,
      branchName: branch.name,
      invoiceNumber: entry.invoiceNumber,
      entryId: entry.id,
      station: entry.station,
      proofPhotoUrl,
    });
  }
  revalidatePath("/dataset/branch");
  revalidatePath("/dataset/review");
  return Response.json({ proofPhotoUrl });
}
