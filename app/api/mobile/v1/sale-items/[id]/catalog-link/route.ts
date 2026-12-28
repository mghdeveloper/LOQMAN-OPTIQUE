import { NextResponse } from "next/server";
import { z } from "zod";
import { linkPendingSaleItemProductAction } from "@/app/erp-fixes-actions";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const linkSchema = z.object({ productId: z.uuid() }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["manage_products", "manage_inventory", "manage_optical_workflow"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const { id } = await params;
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = linkSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Select a catalog product.", 400);

  const result = await linkPendingSaleItemProductAction({ saleItemId: id, productId: parsed.data.productId });
  if ("error" in result && result.error) return mobileApiError("CATALOG_LINK_FAILED", result.error, 400);

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
