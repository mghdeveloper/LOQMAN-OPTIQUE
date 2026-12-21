import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { parseBankStatementCsv } from "@/lib/bank-statement-csv";
import { getPrisma } from "@/lib/prisma";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_MULTIPART_SIZE = MAX_FILE_SIZE + 128 * 1024;
const MAX_ROWS = 5000;

function canManageBankAccounts(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return user.roles.includes("Super Administrator") || user.permissions.has("manage_bank_accounts");
}

async function readUploadBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new TypeError("Upload body is missing.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MULTIPART_SIZE) {
        await reader.cancel();
        throw new RangeError("Upload exceeds the maximum multipart size.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canManageBankAccounts(user)) return Response.json({ error: "You do not have permission to import bank statements." }, { status: 403 });

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_MULTIPART_SIZE) return Response.json({ error: "CSV file exceeds the 5 MB limit." }, { status: 413 });

  let formData: FormData;
  try {
    const body = await readUploadBody(request);
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    formData = await new Request(request.url, { method: "POST", headers, body }).formData();
  } catch (error) {
    if (error instanceof RangeError) return Response.json({ error: "CSV file exceeds the 5 MB limit." }, { status: 413 });
    if (error instanceof TypeError || error instanceof SyntaxError) return Response.json({ error: "Invalid CSV upload." }, { status: 400 });
    throw error;
  }
  const accountId = formData.get("bankAccountId");
  const file = formData.get("file");
  if (typeof accountId !== "string" || !/^[0-9a-f-]{36}$/i.test(accountId)) {
    return Response.json({ error: "Choose a valid bank account." }, { status: 400 });
  }
  if (!(file instanceof File) || file.size < 1 || file.size > MAX_FILE_SIZE || !file.name.toLowerCase().endsWith(".csv")) {
    return Response.json({ error: "Choose a CSV file smaller than 5 MB." }, { status: 400 });
  }

  let contents: string;
  try {
    contents = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch (error) {
    if (error instanceof TypeError) return Response.json({ error: "CSV must be encoded as UTF-8." }, { status: 400 });
    throw error;
  }
  let rows;
  try {
    rows = parseBankStatementCsv(contents, MAX_ROWS);
  } catch (error) {
    if (error instanceof Error) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }

  const prisma = getPrisma();
  const account = await prisma.bankAccount.findFirst({
    where: {
      id: accountId,
      organizationId: user.organizationId,
      isActive: true,
      ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }),
    },
    select: { id: true, name: true, branchId: true },
  });
  if (!account) return Response.json({ error: "Bank account is outside your branch access or inactive." }, { status: 404 });

  const fileHash = createHash("sha256").update(contents, "utf8").digest("hex");
  const fileName = file.name.replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "bank-statement.csv";
  try {
    const batch = await prisma.$transaction(async (tx) => {
      const created = await tx.bankStatementImportBatch.create({
        data: {
          organizationId: user.organizationId,
          bankAccountId: account.id,
          importedById: user.id,
          fileName,
          fileHash,
          rowCount: rows.length,
          importedCount: rows.length,
        },
        select: { id: true },
      });
      await tx.bankStatementLine.createMany({
        data: rows.map((row) => ({
          organizationId: user.organizationId,
          bankAccountId: account.id,
          importBatchId: created.id,
          lineNumber: row.lineNumber,
          importedById: user.id,
          occurredAt: row.occurredAt,
          amount: row.amount,
          reference: row.reference,
          description: row.description,
        })),
      });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "bank_statement.csv_imported",
          entity: "BankStatementImportBatch",
          entityId: created.id,
          branchId: account.branchId,
          metadata: { bankAccountId: account.id, accountName: account.name, fileName, fileHash, rowCount: rows.length },
        },
      });
      return created;
    }, { isolationLevel: "Serializable" });
    return Response.json({ batchId: batch.id, importedCount: rows.length });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return Response.json({ error: "This CSV file has already been imported for the selected account." }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return Response.json({ error: "Bank statement data changed concurrently. Refresh and retry." }, { status: 409 });
    }
    throw error;
  }
}
