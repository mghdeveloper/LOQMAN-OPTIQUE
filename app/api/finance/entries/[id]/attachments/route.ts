import { getCurrentUser } from "@/lib/auth";
import { FINANCE_DOCUMENT_MAX_ENTRY_FILES, FINANCE_DOCUMENT_MAX_FILE_SIZE, FINANCE_DOCUMENT_MAX_FILES, FinanceDocumentUploadError, removeFinanceDocument, sanitizeFinanceDocumentName, storeFinanceDocument } from "@/lib/finance-document-storage";
import { getPrisma } from "@/lib/prisma";

function canManageFinance(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return user.roles.includes("Super Administrator") || user.permissions.has("manage_payments");
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canManageFinance(user)) return Response.json({ error: "You do not have permission to attach finance documents." }, { status: 403 });

  const { id } = await params;
  const prisma = getPrisma();
  const entry = await prisma.financeEntry.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
      branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
    },
    select: { id: true, branchId: true },
  });
  if (!entry) return Response.json({ error: "Finance entry not found in your branch scope." }, { status: 404 });

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  const maximumRequestBytes = FINANCE_DOCUMENT_MAX_FILES * FINANCE_DOCUMENT_MAX_FILE_SIZE + 64 * 1024;
  if (contentLength > maximumRequestBytes) return Response.json({ error: "Upload size exceeds the allowed limit." }, { status: 413 });

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError) return Response.json({ error: "Invalid finance document upload." }, { status: 400 });
    throw error;
  }
  const entries = formData.getAll("files");
  const files = entries.filter((entry): entry is File => entry instanceof File);
  if (entries.length < 1 || entries.length > FINANCE_DOCUMENT_MAX_FILES || files.length !== entries.length) {
    return Response.json({ error: `Choose between 1 and ${FINANCE_DOCUMENT_MAX_FILES} documents.` }, { status: 400 });
  }
  if (files.reduce((total, file) => total + file.size, 0) > maximumRequestBytes) {
    return Response.json({ error: "Upload size exceeds the allowed limit." }, { status: 413 });
  }

  const existingCount = await prisma.financeDocument.count({ where: { financeEntryId: entry.id } });
  if (existingCount + files.length > FINANCE_DOCUMENT_MAX_ENTRY_FILES) {
    return Response.json({ error: `A finance entry can have at most ${FINANCE_DOCUMENT_MAX_ENTRY_FILES} supporting documents.` }, { status: 400 });
  }

  const stored: Awaited<ReturnType<typeof storeFinanceDocument>>[] = [];
  try {
    for (const file of files) stored.push(await storeFinanceDocument(user.organizationId, file));
    const documents = await prisma.$transaction(async (tx) => {
      const currentCount = await tx.financeDocument.count({ where: { financeEntryId: entry.id } });
      if (currentCount + stored.length > FINANCE_DOCUMENT_MAX_ENTRY_FILES) throw new FinanceDocumentUploadError("The supporting document limit was reached. Refresh and retry.");
      const created = [];
      for (const document of stored) {
        created.push(await tx.financeDocument.create({
          data: {
            organizationId: user.organizationId,
            branchId: entry.branchId,
            financeEntryId: entry.id,
            uploadedById: user.id,
            ...document,
          },
          select: { id: true, originalName: true, mediaType: true, byteSize: true },
        }));
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "finance.document_attached",
          entity: "FinanceEntry",
          entityId: entry.id,
          branchId: entry.branchId,
          metadata: { documentCount: created.length, names: created.map((document) => sanitizeFinanceDocumentName(document.originalName)) },
        },
      });
      return created;
    }, { isolationLevel: "Serializable" });
    return Response.json({ documents });
  } catch (error) {
    const cleanupResults = await Promise.allSettled(stored.map((document) => removeFinanceDocument(user.organizationId, document.storageKey)));
    const cleanupErrors = cleanupResults.filter((result): result is PromiseRejectedResult => result.status === "rejected").map((result) => result.reason);
    if (cleanupErrors.length) throw new AggregateError([error, ...cleanupErrors], "Finance document upload failed and temporary files could not all be removed.");
    if (error instanceof FinanceDocumentUploadError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
