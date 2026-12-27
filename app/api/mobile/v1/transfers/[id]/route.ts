import { NextResponse } from "next/server";
import { z } from "zod";
import {
  cancelOpticalOrderBranchTransferAction,
  dispatchOpticalOrderBranchTransferAction,
  dispatchOpticalOrderBranchTransferReturnAction,
  receiveOpticalOrderBranchTransferAction,
  receiveOpticalOrderBranchTransferReturnAction,
  rejectOpticalOrderBranchTransferAction,
} from "@/app/optical-branch-transfer-actions";
import { getCurrentUser } from "@/lib/auth";
import { mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const transferUpdateSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("DISPATCH"),
    handedToName: z.string().trim().min(2).max(120),
    dispatchReference: z.string().trim().min(2).max(100),
    note: z.string().trim().max(500).optional().default(""),
  }).strict(),
  z.object({
    action: z.literal("RECEIVE"),
    receivedByName: z.string().trim().min(2).max(120),
    identityRef: z.string().trim().min(2).max(100),
    signatureRef: z.string().trim().min(2).max(500),
    note: z.string().trim().max(500).optional().default(""),
  }).strict(),
  z.object({
    action: z.literal("REJECT"),
    note: z.string().trim().min(3).max(500),
  }).strict(),
  z.object({
    action: z.literal("RETURN_DISPATCH"),
    handedToName: z.string().trim().min(2).max(120),
    dispatchReference: z.string().trim().min(2).max(100),
    note: z.string().trim().max(500).optional().default(""),
  }).strict(),
  z.object({
    action: z.literal("RETURN_RECEIVE"),
    receivedByName: z.string().trim().min(2).max(120),
    identityRef: z.string().trim().min(2).max(100),
    signatureRef: z.string().trim().min(2).max(500),
    note: z.string().trim().max(500).optional().default(""),
  }).strict(),
  z.object({
    action: z.literal("CANCEL"),
    note: z.string().trim().min(3).max(500),
  }).strict(),
]);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["manage_optical_workflow"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return mobileApiError("INVALID_TRANSFER_ID", "The transfer ID is invalid.", 400);
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = transferUpdateSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the transfer update.", 400);

  const input = { transferId: id };
  const result = parsed.data.action === "DISPATCH"
    ? await dispatchOpticalOrderBranchTransferAction({ ...input, ...parsed.data })
    : parsed.data.action === "RECEIVE"
      ? await receiveOpticalOrderBranchTransferAction({ ...input, ...parsed.data })
      : parsed.data.action === "REJECT"
        ? await rejectOpticalOrderBranchTransferAction({ ...input, ...parsed.data })
        : parsed.data.action === "RETURN_DISPATCH"
          ? await dispatchOpticalOrderBranchTransferReturnAction({ ...input, ...parsed.data })
          : parsed.data.action === "RETURN_RECEIVE"
            ? await receiveOpticalOrderBranchTransferReturnAction({ ...input, ...parsed.data })
            : await cancelOpticalOrderBranchTransferAction({ ...input, ...parsed.data });

  if ("error" in result && result.error) {
    const status = /branch access|active employee|permission/i.test(result.error) ? 403
      : /concurrently|changed concurrently/i.test(result.error) ? 409
        : 422;
    return mobileApiError("TRANSFER_ACTION_REJECTED", result.error, status);
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
