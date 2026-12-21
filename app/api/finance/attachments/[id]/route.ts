import { getCurrentUser } from "@/lib/auth";
import { readFinanceDocument } from "@/lib/finance-document-storage";
import { getPrisma } from "@/lib/prisma";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("view_finances") && !user.permissions.has("manage_payments")) {
    return Response.json({ error: "You do not have permission to view finance documents." }, { status: 403 });
  }
  const { id } = await params;
  const document = await getPrisma().financeDocument.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
      branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
    },
    select: { storageKey: true, originalName: true, mediaType: true, organizationId: true },
  });
  if (!document) return Response.json({ error: "Finance document not found in your branch scope." }, { status: 404 });
  const bytes = await readFinanceDocument(document.organizationId, document.storageKey);
  if (!bytes) return Response.json({ error: "Finance document file is missing." }, { status: 404 });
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
