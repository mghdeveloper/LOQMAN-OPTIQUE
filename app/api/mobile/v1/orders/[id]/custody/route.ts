import { NextResponse } from "next/server";
import { z } from "zod";
import { recordOpticalCustodyEventAction } from "@/app/optical-sales-actions";
import { getCurrentUser } from "@/lib/auth";
import { mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const customerHandoverSchema = z.object({
  handedToName: z.string().trim().min(2).max(120),
  receivedByName: z.string().trim().min(2).max(120),
  identityRef: z.string().trim().min(2).max(100),
  signatureRef: z.string().trim().min(2).max(500),
  note: z.string().trim().max(500).optional().default(""),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["manage_optical_workflow", "workflow_step_customer_delivery"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return mobileApiError("INVALID_ORDER_ID", "The optical order ID is invalid.", 400);
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = customerHandoverSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the customer handover details.", 400);

  const result = await recordOpticalCustodyEventAction({
    orderId: id,
    eventType: "CUSTOMER_HANDOVER",
    ...parsed.data,
    receiverId: "",
  });
  if ("error" in result && result.error) {
    const status = /permission|assigned to your employee|branch access/i.test(result.error) ? 403 : 422;
    return mobileApiError("CUSTOMER_HANDOVER_REJECTED", result.error, status);
  }

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
