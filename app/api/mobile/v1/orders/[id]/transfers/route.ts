import { NextResponse } from "next/server";
import { z } from "zod";
import { requestOpticalOrderBranchTransferAction } from "@/app/optical-branch-transfer-actions";
import { getCurrentUser } from "@/lib/auth";
import { mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const requestSchema = z.object({
  destinationBranchId: z.uuid(),
  note: z.string().trim().max(500).optional().default(""),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["manage_optical_workflow"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return mobileApiError("INVALID_ORDER_ID", "The optical order ID is invalid.", 400);
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = requestSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the transfer details.", 400);

  const result = await requestOpticalOrderBranchTransferAction({ ...parsed.data, orderId: id });
  if ("error" in result && result.error) return mobileApiError("TRANSFER_NOT_REQUESTED", result.error, 422);
  return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
}
