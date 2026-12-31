import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { canAccessDatasetBranch, datasetJson, datasetPermissionError } from "@/lib/dataset-api";
import { mobileApiError, readMobileJson } from "@/lib/mobile-api";
import { getDatasetToday } from "@/lib/dataset-date";

const updateSchema = z.object({ expenseName: z.string().trim().min(1).max(200), amount: z.number().finite().nonnegative() }).strict();

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const permissionError = datasetPermissionError(user, "dataset_branch_entry");
  if (permissionError) return permissionError;
  const { id } = await params;
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = updateSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the expense.", 400);
  const prisma = getPrisma();
  const existing = await prisma.datasetBranchExpense.findFirst({ where: { id, organizationId: user.organizationId, day: new Date(`${getDatasetToday()}T00:00:00.000Z`) } });
  if (!existing) return mobileApiError("EXPENSE_NOT_FOUND", "Today's branch expense was not found.", 404);
  if (!canAccessDatasetBranch(user, existing.branchId)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const expense = await prisma.datasetBranchExpense.update({ where: { id }, data: parsed.data });
  return datasetJson({ expense: { ...expense, amount: Number(expense.amount), day: expense.day.toISOString().slice(0, 10) } });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const permissionError = datasetPermissionError(user, "dataset_branch_entry");
  if (permissionError) return permissionError;
  const { id } = await params;
  const prisma = getPrisma();
  const existing = await prisma.datasetBranchExpense.findFirst({ where: { id, organizationId: user.organizationId, day: new Date(`${getDatasetToday()}T00:00:00.000Z`) } });
  if (!existing) return mobileApiError("EXPENSE_NOT_FOUND", "Today's branch expense was not found.", 404);
  if (!canAccessDatasetBranch(user, existing.branchId)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  await prisma.datasetBranchExpense.delete({ where: { id } });
  return datasetJson({ success: true, id });
}
