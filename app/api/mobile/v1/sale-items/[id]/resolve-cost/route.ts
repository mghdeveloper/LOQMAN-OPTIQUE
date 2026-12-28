import { NextResponse } from "next/server";
import { z } from "zod";
import { resolvePendingSaleItemDetailsAction } from "@/app/erp-fixes-actions";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const resolveCostSchema = z.object({
  description: z.string().trim().min(2).max(200),
  unitCost: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  supplierId: z.union([z.uuid(), z.literal("")]),
  category: z.string().trim().min(2).max(80),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["view_finances", "manage_prices", "manage_accounting"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const { id } = await params;
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = resolveCostSchema.safeParse(body.data);
  if (!parsed.success) {
    return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the supplier cost details.", 400);
  }

  const result = await resolvePendingSaleItemDetailsAction({ saleItemId: id, ...parsed.data });
  if ("error" in result && result.error) return mobileApiError("PENDING_COST_NOT_RESOLVED", result.error, 400);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
