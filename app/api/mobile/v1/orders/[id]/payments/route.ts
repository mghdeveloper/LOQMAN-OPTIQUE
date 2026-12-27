import { NextResponse } from "next/server";
import { z } from "zod";
import { recordOpticalOrderPaymentAction } from "@/app/optical-sales-actions";
import { getCurrentUser } from "@/lib/auth";
import { mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const paymentSchema = z.object({
  amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
  reference: z.string().trim().max(100).optional().default(""),
  bankAccountId: z.union([z.uuid(), z.literal("")]).optional(),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["create_sales", "collect_invoice_payments", "workflow_step_customer_delivery"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return mobileApiError("INVALID_ORDER_ID", "The optical order ID is invalid.", 400);
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = paymentSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the payment details.", 400);

  const result = await recordOpticalOrderPaymentAction({ ...parsed.data, orderId: id });
  if ("error" in result && result.error) {
    const status = /permission|assigned to your employee|branch scope/i.test(result.error) ? 403 : 422;
    return mobileApiError("PAYMENT_NOT_RECORDED", result.error, status);
  }
  return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
}
