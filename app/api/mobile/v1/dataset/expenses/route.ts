import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { canAccessDatasetBranch, datasetJson, datasetPermissionError } from "@/lib/dataset-api";
import { mobileApiError, readMobileJson } from "@/lib/mobile-api";
import { getDatasetToday } from "@/lib/dataset-date";

const expenseSchema = z.object({ branchId: z.uuid(), expenseName: z.string().trim().min(1).max(200), amount: z.number().finite().nonnegative() }).strict();

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const permissionError = datasetPermissionError(user, "dataset_branch_entry");
  if (permissionError && !user.permissions.has("dataset_view")) return permissionError;
  const url = new URL(request.url);
  const branchId = url.searchParams.get("branchId");
  if (branchId && !canAccessDatasetBranch(user, branchId)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const day = getDatasetToday();
  const expenses = await getPrisma().datasetBranchExpense.findMany({
    where: { organizationId: user.organizationId, day: new Date(`${day}T00:00:00.000Z`), ...(branchId ? { branchId } : user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }) },
    orderBy: { createdAt: "asc" }, take: 1000,
  });
  return datasetJson({ day, expenses: expenses.map((row) => ({ ...row, amount: Number(row.amount), day: row.day.toISOString().slice(0, 10), createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() })) });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const permissionError = datasetPermissionError(user, "dataset_branch_entry");
  if (permissionError) return permissionError;
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = expenseSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the expense.", 400);
  const value = parsed.data;
  if (!canAccessDatasetBranch(user, value.branchId)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: { id: value.branchId, organizationId: user.organizationId }, select: { id: true } });
  if (!branch) return mobileApiError("BRANCH_NOT_FOUND", "Choose a branch in your organization.", 404);
  const day = getDatasetToday();
  const expense = await prisma.datasetBranchExpense.create({ data: { organizationId: user.organizationId, branchId: value.branchId, enteredById: user.id, day: new Date(`${day}T00:00:00.000Z`), expenseName: value.expenseName, amount: value.amount } });
  return datasetJson({ expense: { ...expense, amount: Number(expense.amount), day } }, 201);
}
