import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { canAccessDatasetBranch, datasetJson, datasetPermissionError } from "@/lib/dataset-api";
import { mobileApiError, readMobileJson } from "@/lib/mobile-api";
import { getPrisma } from "@/lib/prisma";

const statementSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/), branchId: z.uuid(), companyName: z.string().trim().min(1).max(200),
  statementRef: z.string().trim().max(120).nullable().optional(), requestedTotal: z.number().finite().nonnegative(),
  notes: z.string().trim().max(1000).nullable().optional(),
}).strict();

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const permissionError = datasetPermissionError(user, "dataset_view");
  if (permissionError) return permissionError;
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = statementSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the supplier statement.", 400);
  const value = parsed.data;
  if (!canAccessDatasetBranch(user, value.branchId)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: { id: value.branchId, organizationId: user.organizationId }, select: { id: true } });
  if (!branch) return mobileApiError("BRANCH_NOT_FOUND", "Choose a branch in your organization.", 404);
  const month = new Date(`${value.month}-01T00:00:00.000Z`);
  const statement = await prisma.datasetCompanyStatement.upsert({
    where: { organizationId_branchId_month_companyName: { organizationId: user.organizationId, branchId: value.branchId, month, companyName: value.companyName } },
    create: { organizationId: user.organizationId, branchId: value.branchId, enteredById: user.id, month, companyName: value.companyName, statementRef: value.statementRef || null, requestedTotal: value.requestedTotal, notes: value.notes || null },
    update: { enteredById: user.id, statementRef: value.statementRef || null, requestedTotal: value.requestedTotal, notes: value.notes || null },
  });
  return datasetJson({ statement: { ...statement, month: statement.month.toISOString().slice(0, 10), requestedTotal: Number(statement.requestedTotal) } }, 201);
}
