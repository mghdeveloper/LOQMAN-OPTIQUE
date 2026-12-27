import { NextResponse } from "next/server";
import { z } from "zod";
import { createOpticalOrderAction } from "@/app/optical-sales-actions";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const orderLineSchema = z.object({
  productId: z.uuid(),
  variantId: z.uuid().optional(),
  description: z.string().trim().min(2).max(160),
  quantity: z.number().int().min(1).max(100),
  unitPrice: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  manualPriceOverride: z.boolean().optional(),
});

const createOrderSchema = z.object({
  idempotencyKey: z.uuid(),
  customerId: z.uuid(),
  prescriptionId: z.union([z.uuid(), z.literal("")]),
  workflowTemplateId: z.union([z.uuid(), z.literal("")]).optional(),
  workflowMode: z.enum(["STANDARD", "HUB_SPOKE"]).optional(),
  mainHubReceiverEmployeeId: z.union([z.uuid(), z.literal("")]).optional(),
  paperworkInvoiceReference: z.string().trim().max(100).optional(),
  warrantyIncluded: z.boolean().optional(),
  warrantyDetails: z.string().trim().max(500).optional(),
  warrantyExpiresAt: z.union([z.iso.date(), z.literal("")]).optional(),
  expectedAt: z.union([z.iso.date(), z.literal("")]),
  notes: z.string().trim().max(1000),
  deposit: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  depositMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
  depositBankAccountId: z.union([z.uuid(), z.literal("")]).optional(),
  items: z.array(orderLineSchema).min(1).max(30),
}).strict();

export async function POST(request: Request) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["create_sales", "workflow_step_intake"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = createOrderSchema.safeParse(body.data);
  if (!parsed.success) {
    return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the order details.", 400);
  }

  if (parsed.data.prescriptionId &&
      !user.roles.includes("Super Administrator") &&
      !user.permissions.has("view_prescriptions")) {
    return mobileApiError("PRESCRIPTION_ACCESS_REQUIRED", "Your account cannot use a prescription for an order.", 403);
  }

  if (parsed.data.items.some((item) => item.manualPriceOverride) &&
      !user.roles.includes("Super Administrator") &&
      !user.permissions.has("workflow_manual_price_override") &&
      !user.permissions.has("manage_prices")) {
    return mobileApiError("PRICE_OVERRIDE_NOT_ALLOWED", "Your account cannot override catalog prices.", 403);
  }

  const result = await createOpticalOrderAction({
    ...parsed.data,
    branchId: employee.branchId,
    assignedEmployeeId: employee.id,
    assignToCurrentEmployee: true,
  });

  if ("error" in result && result.error) return mobileApiError("ORDER_NOT_CREATED", result.error, 400);
  return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
}
