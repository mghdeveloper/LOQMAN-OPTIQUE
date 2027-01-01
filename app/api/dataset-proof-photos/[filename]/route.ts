import { getCurrentUser } from "@/lib/auth";
import { getDatasetProofPhotoFilename } from "@/lib/dataset-proof-photo";
import { readOpticalWorkflowDocument } from "@/lib/optical-workflow-document-storage";
import { getPrisma } from "@/lib/prisma";

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("dataset_view") && !user.permissions.has("dataset_branch_entry")) {
    return Response.json({ error: "You do not have permission to view dataset proof photos." }, { status: 403 });
  }

  const { filename } = await params;
  const photoUrl = getDatasetProofPhotoFilename(`/api/dataset-proof-photos/${filename}`);
  if (!photoUrl) return Response.json({ error: "Proof photo not found." }, { status: 404 });
  const entry = await getPrisma().datasetEntry.findFirst({
    where: {
      proofPhotoUrl: `/api/dataset-proof-photos/${filename}`,
      organizationId: user.organizationId,
      branchId: { in: user.branchIds },
      station: { in: ["branch", "branch_old_balance"] },
    },
    select: { id: true },
  });
  if (!entry) return Response.json({ error: "Proof photo not found in your branch access." }, { status: 404 });

  const bytes = await readOpticalWorkflowDocument(user.organizationId, photoUrl);
  if (!bytes) return Response.json({ error: "Proof photo file is missing." }, { status: 404 });
  const extension = filename.split(".").pop()?.toLowerCase();
  const contentType = extension === "jpg" ? "image/jpeg" : extension === "png" ? "image/png" : "image/webp";
  return new Response(bytes, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
