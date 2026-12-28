import { NextResponse } from "next/server";
import { z } from "zod";
import { createPrescriptionLensOrderAction } from "@/app/optical-sales-actions";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const createPrescriptionLensOrderSchema = z.object({
  idempotencyKey: z.uuid(),
  customerId: z.uuid(),
  prescriptionId: z.uuid(),
  lensFamilyId: z.uuid(),
  pricingCharacteristics: z.object({
    baseTypeCode: z.string().trim().min(1).max(60),
    materialCode: z.string().trim().max(60).optional().default(""),
    indexCode: z.string().trim().max(60).optional().default(""),
    tintCode: z.string().trim().max(60).optional().default(""),
    coatingCodes: z.array(z.string().trim().max(60)).max(20).default([]),
    customOptionCodes: z.array(z.string().trim().max(60)).max(20).default([]),
    fittingFeeCode: z.string().trim().max(60).optional().default(""),
  }).strict(),
  manualPricingException: z.object({
    pairSellingPrice: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0),
    supplierOfferDetails: z.string().trim().min(3).max(1500),
  }).strict().optional(),
  frameProductId: z.union([z.uuid(), z.literal("")]).optional().default(""),
  frameVariantId: z.union([z.uuid(), z.literal("")]).optional().default(""),
  frameMeasurements: z.string().trim().max(800).optional().default(""),
  fittingMeasurements: z.string().trim().max(800).optional().default(""),
  minimumDiameter: z.string().regex(/^\d+(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0),
  professionalReviewConfirmed: z.literal(true),
  deposit: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  depositMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
  depositBankAccountId: z.union([z.uuid(), z.literal("")]).optional().default(""),
  notes: z.string().trim().max(1000).optional().default(""),
}).strict();

export async function POST(request: Request) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["create_sales", "workflow_step_intake"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("view_prescriptions")) {
    return mobileApiError("PRESCRIPTION_ACCESS_REQUIRED", "Your account cannot create an order from a prescription.", 403);
  }

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = createPrescriptionLensOrderSchema.safeParse(body.data);
  if (!parsed.success) {
    return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the prescription lens order.", 400);
  }

  const result = await createPrescriptionLensOrderAction({
    ...parsed.data,
    branchId: employee.branchId,
  });
  if ("error" in result && result.error) return mobileApiError("PRESCRIPTION_LENS_ORDER_NOT_CREATED", result.error, 400);

  return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
}
